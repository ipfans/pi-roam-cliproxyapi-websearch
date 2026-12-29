# CLIProxyAPI Web Search

**English** | [简体中文](./README-zh-Hans.md)

Add `web_search` to **Pi Coding Agent CLI** or **Pi Roam** with [one npm package](https://www.npmjs.com/package/@ipfans/pi-roam-cliproxyapi-websearch). The tool uses the CLIProxyAPI provider already configured in that host. It does not start a proxy, store a second API key, or share credentials between hosts.

## Install

You need [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) v7.3.5 or later and a model that supports native Responses `web_search`. Follow the instructions for your host. If the provider already lists your models, skip the provider setup.

### Pi Coding Agent CLI

1. If needed, install [the CLI provider](https://github.com/router-for-me/pi-cliproxyapi-provider) with `pi install npm:@router-for-me/pi-cliproxyapi-provider` and run `/login CLIProxyAPI` in Pi.
2. Install the search extension:

   ```sh
   pi install npm:@ipfans/pi-roam-cliproxyapi-websearch
   ```

3. Restart Pi or run `/reload`. Disable any other extension that registers `web_search` to avoid name conflicts.

The provider still handles `/login`, `~/.pi/agent/cliproxyapi.json` and `CLIPROXYAPI_*` settings. Search resolves the endpoint, headers and credentials through Pi's model registry, including custom `providerId` values.

| Command | Effect |
| --- | --- |
| `/websearch-model` | Show available search models. |
| `/websearch-model <model-id>` | Save a model preference in `cliproxyapi-websearch.json` in Pi's agent directory. |
| `/websearch-model reset` | Return to automatic model selection. |

Automatic selection prefers the current CLIProxyAPI model. If the session uses another provider, search prefers a known search model in the CLIProxyAPI catalog, then the first available model. CLI searches use the standard service tier.

### Pi Roam

1. If needed, open **Settings → This Pi → Plugins → Add plugin**, install and enable [the Roam provider](https://github.com/ipfans/pi-roam-cliproxyapi-provider) (`npm:pi-roam-cliproxyapi-provider`). Sign in under **Settings → + New → Model provider → CLIProxyAPI** in the target workspace or Global.
2. In **Add plugin**, enter `npm:@ipfans/pi-roam-cliproxyapi-websearch`. Enable **CLIProxyAPI Web Search** and apply the changes. If the `pi-roam` command is installed, you can instead run:

   ```sh
   pi-roam plugin install npm:@ipfans/pi-roam-cliproxyapi-websearch
   ```

3. Ask an agent in a workspace with **Use** access to the provider to search the web. Manage the switch under **Settings → Agent tools → CLIProxyAPI Web Search**.

Roam uses the session's CLIProxyAPI account and model. If the session uses another provider, it selects the nearest permitted CLIProxyAPI account. Pass `model` to `web_search` to select a listed model for one call. Each search obtains fresh authorization from the selected account. Supported Fast and Ultra Fast tiers may cost more.

## Use the tool

Ask the agent to search, or use Code Mode (in the CLI, enable it with `defaultTools: ["+codemode"]`):

```js
const result = await tools.web_search({ query: "What changed in the latest Node.js release?" });
text(result.text);
text(result.sources); // [{ url, title? }, ...]
```

The result contains the query, a Markdown summary (`text`) and deduplicated `sources`. The list is empty if the service returns no sources. The search request does not include the session history or local coding tools. Failed searches are not retried with another provider.

- **No model, 401 or 403:** Check the provider's permissions, sign in again or refresh its models. Roam does not read CLI credentials.
- **404 or no results:** Check the reverse proxy's path prefix and SSE forwarding for `POST /backend-api/codex/responses`. A gateway that only serves Chat Completions is not sufficient.

## Development

Tested with Pi CLI 1.12.0 and CLI provider 1.5.3, and with Pi Roam 1.11.0 and 1.12.0 and Roam provider 0.1.0. The CLI extension requires Node.js ≥ 22.19.0. Use Node.js ≥ 26.15.1 for Roam and the full test suite. No build or live API key is required.

```sh
npm ci --ignore-scripts
npm run check       # TypeScript, Biome, plugin validation and both test suites
npm run test:cli    # CLI loader, provider registry, Code Mode and shared SSE
npm run test:roam   # Isolated Roam server, worker and provider sign-in
npm pack --dry-run
```

To try a checkout, run `pi -e "$PWD"` or `pi-roam plugin install "$PWD"` from its root instead of installing the npm package.

## Releasing

Update [CHANGELOG.md](./CHANGELOG.md) and commit it. From a clean `main`, run `npm version patch` (or `minor` / `major`) to update both manifests and the lockfile, commit and tag the release. Push `main` and the new tag together, e.g. `git push --atomic origin main vX.Y.Z` with the actual version.

[GitHub Actions](https://github.com/ipfans/pi-roam-cliproxyapi-websearch/actions/workflows/publish.yml) checks the tag and tests both hosts before publishing the verified tarball via npm Trusted Publishing (OIDC). Stable versions use `latest`, prereleases use `next`. A manual workflow run builds and checks the package without publishing it.

## License

[MIT](./LICENSE). Based on [hkfires/pi-cliproxyapi-websearch v0.2.2](https://github.com/hkfires/pi-cliproxyapi-websearch/tree/1286730), copyright © 2026 hkfires.
