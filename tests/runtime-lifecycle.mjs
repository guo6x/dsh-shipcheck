import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ShipcheckRuntime } from '../src/index.js'
import { ShipcheckStore } from '../src/store.js'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
function fakeRuntime({ cleanupError = null, cleanupPending = false } = {}) {
  const runtime = new ShipcheckRuntime({ store: { holdArtifacts() { return async () => {} } } })
  const state = { disposals: 0, pilots: [] }
  runtime.pilotModule = {
    PilotPool: class {
      pilots = new Map()
      for(key) {
        if (!this.pilots.has(key)) {
          const pilot = {
            url: '', lock: Promise.resolve(),
            withOp(fn) { const op = this.lock.then(fn); this.lock = op.catch(() => {}); return op },
          }
          state.pilots.push(pilot)
          this.pilots.set(key, pilot)
        }
        return this.pilots.get(key)
      }
      async disposeAll() {
        state.disposals++
        if (cleanupError) throw new Error(cleanupError)
        this.pilots.clear()
        return { cleanupPending }
      }
    },
  }
  return { runtime, state }
}

test('same-session journeys cannot interleave individually locked browser actions', async () => {
  const { runtime } = fakeRuntime()
  const journey = page => runtime.withPilot('same', async pilot => {
    await pilot.withOp(async () => { pilot.url = page })
    await sleep(15)
    return pilot.withOp(async () => pilot.url)
  })
  try { assert.deepEqual(await Promise.all([journey('page-a'), journey('page-b')]), ['page-a', 'page-b']) }
  finally { await runtime.dispose() }
})

test('different sessions may run concurrently without disposing an active peer', async () => {
  const { runtime, state } = fakeRuntime()
  let active = 0
  let maximum = 0
  const journey = id => runtime.withPilot(id, async () => {
    active++
    maximum = Math.max(maximum, active)
    await sleep(20)
    assert.equal(state.disposals, 0)
    active--
  })
  try {
    await Promise.all([journey('a'), journey('b')])
    assert.equal(maximum, 2)
    assert.equal(state.disposals, 1)
  } finally { await runtime.dispose() }
})

test('a real browser-cleanup failure is not returned as successful execution', async () => {
  const { runtime } = fakeRuntime({ cleanupError: 'permission denied while stopping browser' })
  try { await assert.rejects(runtime.withPilot('a', async () => 'page passed'), /permission denied/) }
  finally { await runtime.dispose().catch(() => {}) }
})

test('disposing rejects new work and queued work instead of letting it restart browsers', async () => {
  const { runtime, state } = fakeRuntime()
  let finish
  const blocked = new Promise(resolve => { finish = resolve })
  const active = runtime.withPilot('a', async () => blocked)
  await sleep(0)
  const queued = runtime.withPilot('a', async () => 'should not run')
  const queuedRejection = assert.rejects(queued, /disposed|closing/)
  const disposal = runtime.dispose()
  finish('done')
  await Promise.all([active, queuedRejection, disposal])
  await assert.rejects(runtime.withPilot('b', async () => {}), /disposed|closing/)
  assert.equal(state.pilots.length, 1)
})

test('baseline screenshots survive report-window pruning', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shipcheck-baseline-retain-'))
  try {
    const store = new ShipcheckStore(dir)
    await mkdir(store.artifactsDir, { recursive: true })
    const path = join(store.artifactsDir, 'baseline-only.png')
    await writeFile(path, 'baseline evidence')
    const old = new Date(Date.now() - 60 * 60 * 1000)
    await utimes(path, old, old)
    await store.saveBaseline('reviewed', { screenshot_path: path })
    await store.pruneArtifacts()
    assert.ok(existsSync(path))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('active writers protect older unfinished evidence until their last lease ends', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shipcheck-active-artifacts-'))
  try {
    const store = new ShipcheckStore(dir)
    await mkdir(store.artifactsDir, { recursive: true })
    const path = join(store.artifactsDir, 'unfinished.png')
    await writeFile(path, 'step one of a long flow')
    const old = new Date(Date.now() - 60 * 60 * 1000)
    await utimes(path, old, old)
    const releaseA = store.holdArtifacts()
    const releaseB = store.holdArtifacts()
    await store.pruneArtifacts()
    assert.ok(existsSync(path))
    await releaseA()
    assert.ok(existsSync(path))
    await releaseB()
    assert.equal(existsSync(path), false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('unreadable retained metadata makes artifact pruning conservative', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shipcheck-corrupt-metadata-'))
  try {
    const store = new ShipcheckStore(dir)
    await store.init()
    await mkdir(store.artifactsDir, { recursive: true })
    const path = join(store.artifactsDir, 'recoverable.png')
    await writeFile(path, 'recoverable')
    const old = new Date(Date.now() - 60 * 60 * 1000)
    await utimes(path, old, old)
    await writeFile(join(store.reportsDir, 'incomplete.json'), '{')
    assert.equal(await store.pruneArtifacts(), 0)
    assert.ok(existsSync(path))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('a pending profile cleanup is explicitly surfaced, not reported as fully stopped', async () => {
  const { runtime } = fakeRuntime({ cleanupPending: true })
  try { await assert.rejects(runtime.withPilot('a', async () => 'page passed'), /cleanup is pending/) }
  finally { await runtime.dispose().catch(() => {}) }
})

test('baseline image references survive moving metadata between path conventions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shipcheck-portable-baseline-'))
  try {
    const store = new ShipcheckStore(dir)
    await mkdir(store.artifactsDir, { recursive: true })
    const path = join(store.artifactsDir, 'portable-baseline.png')
    await writeFile(path, 'baseline')
    const old = new Date(Date.now() - 60 * 60 * 1000)
    await utimes(path, old, old)
    await store.saveBaseline('windows-origin', { screenshot_path: 'C:\\old-host\\artifacts\\portable-baseline.png' })
    await store.pruneArtifacts()
    assert.ok(existsSync(path))
  } finally { await rm(dir, { recursive: true, force: true }) }
})


test('matrix reuses its journey lease instead of re-entering its own session queue', { timeout: 2000 }, async () => {
  const { runtime, state } = fakeRuntime()
  let id = 0
  runtime.store.saveReport = async report => ({ id: 'matrix-' + ++id, ...report })
  runtime.runWithPilot = async (_pilot, args) => ({
    id: 'route-' + ++id, status: 'passed', summary: { total: 1, passed: 1, warnings: 0, failed: 0 },
    checks: [{ id: 'fixture', category: 'availability', status: 'pass', message: 'fixture' }],
    evidence: { url: args.url, screenshot_path: 'fixture-not-written.png' },
  })
  try {
    const result = await runtime.matrix({ urls: ['http://127.0.0.1:3000/a', 'http://127.0.0.1:3000/b'] })
    assert.equal(result.route_summary.total, 2)
    assert.equal(result.route_summary.passed, 2)
    assert.equal(state.pilots.length, 1)
    assert.equal(state.disposals, 1)
  } finally { await runtime.dispose() }
})

