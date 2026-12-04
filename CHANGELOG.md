# Changelog

All notable changes to dsh-shipcheck.

## [0.4.2] - 2026-12-04

### Security

- Enforce the exact listener authority in the panel request fence: Host port must match the real socket localPort, Origin scheme must match the HTTP/HTTPS listener, only same-origin/none Fetch-Metadata is accepted, and Host userinfo/path/query/hash is rejected. Added real-socket regressions.
- Require application/json for every HTTP mutation before reading bodies or dispatching browser work. Reject markerless, missing-content-type and same-origin text/plain writes with 415, while preserving native JSON clients.

### Fixed

- Queue whole journeys by agent session while preserving concurrency across sessions; pass the DSH execution context through tools. Reject new/queued work during shutdown.
- Surface browser-stop errors and pending profile cleanup instead of silently reporting successful teardown.
- Protect long-running in-process evidence writers, retained baseline screenshots and unreadable metadata during artifact pruning; use the configured store and unique screenshot filenames.

- Stop the check's own browser when `shipcheck_run`, `shipcheck_flow`, or `shipcheck_matrix` ends — success or failure — and release the temporary profile it used. A matrix keeps one browser for all routes and stops it once. The short-lived check browser never attaches to the interactive `dsh-pilot` cockpit session.
- Harden the `/dsh-shipcheck/*` panel routes with the host's browser-trust fence: `Host` must be a loopback authority, `sec-fetch-site: cross-site` is refused, and an attached `Origin` must be the listener's own authority. A cross-site form POST could previously trigger a real browser run and write a report.
- Prune screenshots with the retained report window instead of growing `artifacts/` forever; files newer than ten minutes are never removed so a concurrent run cannot lose its screenshot.
- Validate tool arguments before borrowing a browser, so a malformed URL or an empty route/step list never launches one.

## [0.4.1] - 2026-08-26

### Fixed

- Dock the release panel on the right side by default so it no longer covers the browser cockpit or palate controls when multiple panels are open.

## [0.4.0] - 2026-08-26

### Added

- `shipcheck_flow` for bounded real-browser journeys with navigate, click, fill, press, wait, wait-for, and assert steps.
- Per-step screenshots, redacted input evidence, stop-on-failure behavior, and final-page acceptance checks.
- Web panel flow mode with editable JSON steps and a local `/dsh-shipcheck/flow` endpoint.

## [0.3.0] - 2026-08-26

### Added

- Multi-route acceptance matrices for checking 1-20 URLs in one release gate.
- Independent route screenshots, JSON reports, and namespaced baselines with an aggregate matrix report.
- A local `/dsh-shipcheck/matrix` endpoint for the Web panel and other local clients.

## [0.2.0] - 2026-08-25

### Added

- Browser runtime telemetry for console errors, uncaught exceptions, console warnings, and failed/HTTP 4xx-5xx network requests.
- Runtime failures are saved as structured report evidence and fail `shipcheck_run` with concrete URLs, messages, and source locations.

## [0.1.0] - 2026-08-25

### Added

- Real-browser page inspection through dsh-pilot.
- Deterministic content, accessibility, layout, contract, and baseline checks.
- Named baselines, screenshots, JSON reports, recent-history tool, and a Web UI panel.
