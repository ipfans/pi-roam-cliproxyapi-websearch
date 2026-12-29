# CLIProxyAPI 网络搜索

[English](./README.md) | **简体中文**

用[同一个 npm 包](https://www.npmjs.com/package/@ipfans/pi-roam-cliproxyapi-websearch)为 **Pi Coding Agent CLI** 或 **Pi Roam** 添加 `web_search`。插件复用当前宿主中已配置的 CLIProxyAPI Provider，不启动代理、不另存密钥，也不跨宿主读取凭据。

## 安装

需要已运行的 [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) v7.3.5 或更高版本，以及支持 Responses 原生 `web_search` 的模型。只需按所用宿主的步骤安装。若已有 Provider 且能看到模型列表，可跳过配置 Provider 的步骤。

### Pi Coding Agent CLI

1. 如尚未配置，请先运行 `pi install npm:@router-for-me/pi-cliproxyapi-provider` 安装 [CLI Provider](https://github.com/router-for-me/pi-cliproxyapi-provider)，然后在 Pi 中执行 `/login CLIProxyAPI`。
2. 安装搜索扩展：

   ```sh
   pi install npm:@ipfans/pi-roam-cliproxyapi-websearch
   ```

3. 重启 Pi 或执行 `/reload`。如已安装其他注册了 `web_search` 的扩展，请先将其停用，以免重名。

已有的 `/login`、`~/.pi/agent/cliproxyapi.json` 或 `CLIPROXYAPI_*` 配置仍由 Provider 解析。搜索通过 Pi 的模型注册表获取当前地址、请求头和凭据，支持自定义 `providerId`。

| 命令 | 作用 |
| --- | --- |
| `/websearch-model` | 显示可用搜索模型。 |
| `/websearch-model <模型 ID>` | 将模型偏好保存至 Pi 智能体目录下的 `cliproxyapi-websearch.json`。 |
| `/websearch-model reset` | 恢复自动选择。 |

自动模式优先使用当前 CLIProxyAPI 模型。若会话使用其他 Provider，搜索会先从 CLIProxyAPI 目录中选择已知搜索模型，否则使用第一个可用模型。CLI 搜索使用标准服务等级。

### Pi Roam

1. 如尚未配置，请在 **Settings → This Pi → Plugins → Add plugin** 中安装并启用 [Roam Provider](https://github.com/ipfans/pi-roam-cliproxyapi-provider)（`npm:pi-roam-cliproxyapi-provider`）。在目标工作区或 Global 的 **Settings → + New → Model provider → CLIProxyAPI** 中填写地址并登录。
2. 在 **Add plugin** 输入 `npm:@ipfans/pi-roam-cliproxyapi-websearch`，启用 **CLIProxyAPI 网络搜索** 并应用更改。已安装 `pi-roam` 命令时也可以运行：

   ```sh
   pi-roam plugin install npm:@ipfans/pi-roam-cliproxyapi-websearch
   ```

3. 在对 Provider 具有 **Use** 权限的工作区中让智能体搜索。可在 **Settings → Agent tools → CLIProxyAPI 网络搜索** 中管理开关。

Roam 优先使用当前会话的 CLIProxyAPI 账户和模型。若当前模型来自其他 Provider，则选择离会话最近且有权使用的 CLIProxyAPI 账户。可通过 `web_search` 的 `model` 参数为单次搜索选择该账户目录中的模型。每次搜索都会向所选账户重新获取授权。模型支持的 Fast 和 Ultra Fast 等级可能增加费用。

## 调用与排查

可以直接让智能体搜索，也可以在 Code Mode 中调用（CLI 可通过 `defaultTools: ["+codemode"]` 启用）：

```js
const result = await tools.web_search({ query: "Node.js 最新版本有哪些变化？" });
text(result.text);
text(result.sources); // [{ url, title? }, ...]
```

结果包含查询 `query`、Markdown 摘要 `text` 和去重的 `sources`。如果服务未返回来源，列表为空。搜索请求不包含会话历史或本地编码工具。搜索失败时不会改用其他 Provider 重试。

- **无模型 / 401 / 403**：检查 Provider 的访问权限，重新登录或刷新模型。Roam 不会读取 CLI 的凭据。
- **404 / 无结果**：检查反向代理的路径前缀，以及是否为 `POST /backend-api/codex/responses` 转发 SSE 流。仅提供 Chat Completions 的网关不适用。

## 开发

已验证 Pi CLI 1.12.0 搭配 CLI Provider 1.5.3，以及 Pi Roam 1.11.0、1.12.0 搭配 Roam Provider 0.1.0。仅使用 CLI 扩展需要 Node.js ≥ 22.19.0。Roam 和完整测试需要 Node.js ≥ 26.15.1。无需构建或真实 API 密钥。

```sh
npm ci --ignore-scripts
npm run check       # TypeScript、Biome、插件校验及两端测试
npm run test:cli    # CLI 加载、模型注册表、Code Mode 及共享 SSE 解析
npm run test:roam   # 隔离的 Roam 服务、工作进程和 Provider 登录
npm pack --dry-run
```

如需改用本地代码，可在仓库根目录运行 `pi -e "$PWD"` 或 `pi-roam plugin install "$PWD"`。

## 发布

更新并提交 [CHANGELOG.md](./CHANGELOG.md)。在工作区干净的 `main` 上运行 `npm version patch`（也可用 `minor` / `major`），同步两个清单和锁文件，生成提交和版本标签。将 `vX.Y.Z` 替换为实际标签后，执行 `git push --atomic origin main vX.Y.Z`。

[GitHub Actions](https://github.com/ipfans/pi-roam-cliproxyapi-websearch/actions/workflows/publish.yml) 会校验标签、测试两个宿主，再通过 npm Trusted Publishing（OIDC）发布验证过的包。正式版使用 `latest`，预发布版使用 `next`。手动运行工作流只测试和打包，不发布。

## 许可证

[MIT](./LICENSE)。基于 [hkfires/pi-cliproxyapi-websearch v0.2.2](https://github.com/hkfires/pi-cliproxyapi-websearch/tree/1286730)，原作版权 © 2026 hkfires。
