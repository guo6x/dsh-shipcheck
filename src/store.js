import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

const MAX_HISTORY = 100
/** Never delete an artifact this recent: a concurrent run may not have saved
 * its report (and therefore its reference) yet. */
const ARTIFACT_GRACE_MS = 10 * 60 * 1000

/** Collect every artifact file name a saved report points at. */
function collectScreenshotNames(value, names) {
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) collectScreenshotNames(item, names)
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'screenshot_path' && typeof child === 'string' && child !== '') names.add(basename(child.replaceAll('\\', '/')))
    else collectScreenshotNames(child, names)
  }
}

export class ShipcheckStore {
  constructor(dir, { now = Date.now } = {}) {
    this.dir = dir
    this.now = now
    this.baselinesDir = join(dir, 'baselines')
    this.reportsDir = join(dir, 'reports')
    this.artifactsDir = join(dir, 'artifacts')
    this.artifactWriters = 0
  }

  async init() {
    await mkdir(this.baselinesDir, { recursive: true })
    await mkdir(this.reportsDir, { recursive: true })
  }

  slug(value) {
    const slug = String(value ?? 'default').normalize('NFKC').toLocaleLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
    return slug || 'default'
  }

  async saveBaseline(name, evidence) {
    await this.init()
    const baseline = { name, saved_at: new Date().toISOString(), evidence }
    await writeFile(join(this.baselinesDir, `${this.slug(name)}.json`), JSON.stringify(baseline, null, 2) + '\n', 'utf8')
    return baseline
  }

  async getBaseline(name) {
    if (!name) return null
    try { return JSON.parse(await readFile(join(this.baselinesDir, `${this.slug(name)}.json`), 'utf8')) } catch { return null }
  }

  async saveReport(report) {
    await this.init()
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const saved = { id, ...report }
    await writeFile(join(this.reportsDir, `${id}.json`), JSON.stringify(saved, null, 2) + '\n', 'utf8')
    const names = (await readdir(this.reportsDir)).filter(name => name.endsWith('.json')).sort().reverse()
    for (const stale of names.slice(MAX_HISTORY)) {
      try { await rm(join(this.reportsDir, stale), { force: true }) } catch {}
    }
    await this.pruneArtifacts()
    return saved
  }

  /**
   * Keep screenshots bound to the retained report window. A file is removed
   * only when no retained report references it and it is older than the grace
   * window, so a report never points at a deleted screenshot.
   * @returns the number of removed artifact files.
   */
  /** Defer pruning until all in-process journeys have saved their evidence. */
  holdArtifacts() {
    this.artifactWriters += 1
    let released = false
    return async () => {
      if (released) return
      released = true
      this.artifactWriters -= 1
      if (this.artifactWriters === 0) await this.pruneArtifacts()
    }
  }

  async pruneArtifacts() {
    if (this.artifactWriters > 0) return 0
    let names
    try { names = await readdir(this.artifactsDir) } catch { return 0 }
    if (names.length === 0) return 0
    const keep = new Set()
    for (const dir of [this.reportsDir, this.baselinesDir]) {
      let records
      try { records = await readdir(dir) } catch (error) {
        if (error.code === 'ENOENT') continue
        return 0
      }
      for (const name of records.filter(value => value.endsWith('.json'))) {
        try { collectScreenshotNames(JSON.parse(await readFile(join(dir, name), 'utf8')), keep) } catch {
          // A concurrent/partially written or damaged record may own old images.
          return 0
        }
      }
    }
    const cutoff = this.now() - ARTIFACT_GRACE_MS
    let removed = 0
    for (const name of names) {
      if (this.artifactWriters > 0) return removed
      if (keep.has(name)) continue
      const path = join(this.artifactsDir, name)
      try {
        const info = await stat(path)
        if (!info.isFile() || info.mtimeMs > cutoff) continue
        await rm(path, { force: true })
        removed += 1
      } catch {}
    }
    return removed
  }

  async history(limit = 12) {
    await this.init()
    const names = (await readdir(this.reportsDir)).filter(name => name.endsWith('.json')).sort().reverse().slice(0, Math.max(1, Math.min(50, Number(limit) || 12)))
    const reports = []
    for (const name of names) {
      try { reports.push(JSON.parse(await readFile(join(this.reportsDir, name), 'utf8'))) } catch {}
    }
    return reports
  }
}
