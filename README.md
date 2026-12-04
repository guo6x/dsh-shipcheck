# 🚢 dsh-shipcheck — evidence before ship

[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com) [![ci](https://github.com/guo6x/dsh-shipcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/guo6x/dsh-shipcheck/actions/workflows/ci.yml) · [中文说明](README.zh.md) · [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin

> A frontend is not ready because an agent says “looks good”. It is ready when a real browser produces evidence.

`dsh-shipcheck` is an evidence-first frontend release checker for DeepSeek Harness. It uses `dsh-pilot` to open the real page, then produces deterministic checks, screenshots, named baselines, and reproducible JSON reports. It does not edit the project or auto-dismiss failures. Its evidence format is designed to accept higher-level design judgments from `dsh-palate` in the next integration phase.

## Why this is different

Style libraries give an agent advice. Browser drivers give it hands. Shipcheck closes the delivery loop with facts first; a later palate integration can add design judgment without replacing the evidence:

```text
project URL → real browser → page evidence → deterministic checks → baseline diff → report with screenshot
```

The first version checks:

- page availability, title, visible body, and primary heading
- missing image alternative text and unnamed controls/links
- horizontal overflow at the captured viewport
- required/forbidden text and required CSS selectors
- structural regressions against an explicit named baseline
- browser runtime failures: console errors, uncaught exceptions, and failed/HTTP 4xx-5xx requests

Every failure includes concrete evidence. A baseline is only written by the explicit `shipcheck_baseline` tool; a normal run never changes the saved baseline.

## Tools

| Tool | Purpose |
|---|---|
| `shipcheck_run` | Inspect a URL in a real browser, run checks, compare a baseline, save a screenshot and JSON report |
| `shipcheck_matrix` | Inspect 1-20 URLs as one release gate; keep route-level screenshots, reports, failures, and baselines |
| `shipcheck_flow` | Execute a bounded user journey with real browser actions, step screenshots, assertions, and redacted evidence |
| `shipcheck_baseline` | Explicitly capture a reviewed URL as a named structural baseline |
| `shipcheck_history` | List recent reports and their pass/fail summaries |

The Web panel adds the same local-first flow: choose **单页**, **多路由**, or **流程**, then inspect the status, failed checks, screenshots, and recent history.

## Install and first check

Install the GitHub sources, **Pilot first**, into the profile you actually run. The unscoped npm `dsh-pilot` is a different project. The commands below are for a CLI web profile; desktop users should use the active desktop profile’s own plugin installer.

```sh
dsh plugin --profile web add "github:guo6x/dsh-pilot#v0.7.4"
dsh plugin --profile web add "github:guo6x/dsh-shipcheck#v0.4.2"
```

Reload/restart the **active DSH host**, refresh its GUI and start a new chat. Open the `🚢` panel with an authorized local URL such as `http://127.0.0.1:3000`. The icon only proves that the client loaded; verify a real tool result, screenshot and cleanup too.

For an agent-driven run, ask:

> Run `shipcheck_run` on `http://127.0.0.1:3000` as project `checkout`, require the visible text `Checkout`, forbid `Something went wrong`, and tell me whether it is safe to continue manual review. Do not modify files.

After a human reviews a healthy page:

> Capture the current checkout page as the `checkout` shipcheck baseline with `shipcheck_baseline`. Then run `shipcheck_run` again and explain any structural regression with the evidence paths.

For a release with several important routes, ask:

> Run `shipcheck_matrix` for `http://127.0.0.1:3000/`, `http://127.0.0.1:3000/login`, and `http://127.0.0.1:3000/checkout` as matrix `checkout-release`. Require `Checkout` on every route, forbid `Something went wrong`, and report which route failed with its screenshot and JSON report path.

The matrix runs routes sequentially in one real browser session. Each route is saved as its own report and uses a generated baseline name under `<matrix-name>/<route-key>`, so the login page cannot overwrite the checkout page's baseline. The matrix report then aggregates all checks and includes a route-by-route summary.

For a real user journey, ask:

> Run `shipcheck_flow` from `http://127.0.0.1:3000/login` as `checkout-login`. Fill the Email and Password fields, click `#submit`, wait for the URL to include `/dashboard`, assert that `Logged in` is visible, and tell me whether the journey passed. Do not modify files.

The flow accepts up to 30 ordered steps (`navigate`, `click`, `fill`, `press`, `wait`, `wait_for`, `assert`), captures each step and stops at the first failure. Saved **fill arguments** use `[redacted]`; this is not full-page anonymization: screenshots, visible DOM content, URLs and application responses can still contain private data. Only inspect authorized environments and provide explicit steps before submitting external data.

The plugin stores local evidence under `$DSH_HOME/shipcheck/`:

```text
shipcheck/
├── artifacts/       # screenshots, pruned with the report window
├── baselines/       # explicit named baselines
└── reports/         # recent JSON reports, capped at 100
```

A 20-route matrix uses up to 21 report entries: one aggregate plus one per route. Artifact pruning waits for active in-process journeys to finish; it then removes only files older than ten minutes that no retained report **or baseline** references. Unreadable metadata makes pruning conservative. The latest-100 report window still applies; export evidence you need to retain indefinitely.

No API key, cloud dashboard, embedding service, or automatic project write is required. `dsh-pilot` is a separate profile-level companion because DSH blocks GitHub repositories nested inside plugin dependencies; Shipcheck gives a clear error if it is missing.

Shipcheck uses its **own short-lived browser pool**, independent of the interactive Pilot cockpit. Whole journeys in the same agent session are queued; different sessions may overlap. When the last overlapping journey finishes, the pool is stopped and its temporary profiles are released. A matrix reuses one browser for its routes. Real stop failures or pending profile removal are surfaced, not reported as completed teardown; a hard-killed host can still require manual recovery. It never attaches to or stops your personal browser or the separate Pilot cockpit.

## Upgrade and uninstall

Upgrade from the same GitHub source/tag, reload the host, then verify `dsh plugin --profile web list dsh-shipcheck` (or the desktop installer’s active-profile version). Let active checks finish before removing Shipcheck from the same profile with `dsh plugin --profile web remove dsh-shipcheck`, then reload. Remove Pilot only if nothing else uses it. Baselines/reports/screenshots are intentionally retained: uninstall is not permission to erase your evidence.

## Honest limits

- This is a release gate, not a full visual regression lab; the first baseline compares stable structure and text drift, not pixel-perfect screenshots across operating systems.
- The first release does not yet score the page with dsh-palate principles; it stores the evidence shape needed for that integration.
- Runtime telemetry uses the browser's CDP events. If the companion browser does not expose that capability, Shipcheck reports an explicit warning instead of pretending the runtime is clean.
- A passing automated run still needs human review for product semantics, content quality, and intentional exceptions.
- The `/dsh-shipcheck/*` panel routes are loopback and same-origin only, mirroring the host's `/api` browser-trust fence: `Host` must name a loopback authority, a `sec-fetch-site: cross-site` request is refused, and an attached `Origin` must be the listener's own authority. The agent tools are unaffected, but the panel is not reachable through a remote or reverse-proxied deployment.

## Develop

```sh
pnpm install
pnpm test
```

The core tests use fake evidence and do not require a browser. The real browser path is exercised when `shipcheck_run`, `shipcheck_matrix`, or `shipcheck_flow` is used in a DSH Web profile.

MIT licensed.
