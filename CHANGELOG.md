# Changelog

## [0.3.0]

First public release of `@ipfans/pi-roam-cliproxyapi-websearch` for both hosts.

- Add a Pi Roam plugin alongside the Pi Coding Agent CLI extension. Reuse the session's authorized CLIProxyAPI provider and expose a workspace web search switch.
- Support custom provider IDs registered by the CLI provider, including in `/websearch-model`.
- Share native Responses search and SSE parsing across both hosts. Reject missing credentials and redirects, redact echoed credentials from gateway errors and support final-only output snapshots.

## [0.2.2]

- Upstream baseline: [hkfires/pi-cliproxyapi-websearch](https://github.com/hkfires/pi-cliproxyapi-websearch/tree/1286730).
