import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import {
	discoverAndLoadExtensions,
	type ExtensionToolContext,
	ModelRegistry,
	ModelRuntime,
} from "@earendil-works/pi-coding-agent";

it("uses the router-for-me provider's custom id, catalog and credentials through Pi's runtime", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pi-websearch-provider-"));
	const previous = process.env;
	process.env = { ...previous, PI_CODING_AGENT_DIR: dir };
	for (const name of Object.keys(process.env)) if (name.startsWith("CLIPROXYAPI_")) delete process.env[name];
	t.after(async () => {
		process.env = previous;
		await rm(dir, { recursive: true, force: true });
	});
	const paths: string[] = [];
	const proxy = createServer(async (req, res) => {
		paths.push(req.url!);
		if (req.headers.authorization !== "Bearer cli-test-key") return res.writeHead(401).end();
		if (req.method === "GET") return res.end(JSON.stringify({ models: [{ slug: "gpt-5.5" }] }));
		let body = "";
		for await (const chunk of req) body += chunk;
		const request = JSON.parse(body);
		if (request.model !== "gpt-5.5" || request.tools[0].type !== "web_search") return res.writeHead(400).end();
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		res.end('data: {"type":"response.output_text.delta","delta":"CLI result"}\n\n');
	});
	proxy.listen(0, "127.0.0.1");
	await once(proxy, "listening");
	t.after(() => proxy.close());
	const addr = proxy.address();
	assert.ok(addr && typeof addr !== "string");
	await writeFile(
		join(dir, "cliproxyapi.json"),
		JSON.stringify({
			baseUrl: `http://127.0.0.1:${addr.port}/proxy/v1`,
			apiKey: "cli-test-key",
			providerId: "work-proxy",
		}),
	);
	const loaded = await discoverAndLoadExtensions(
		[resolve("node_modules/@router-for-me/pi-cliproxyapi-provider"), resolve(".")],
		dir,
		dir,
	);
	assert.deepEqual(loaded.errors, []);
	const runtime = await ModelRuntime.create({ modelsPath: null, refreshOnCreate: false });
	t.after(() => runtime.dispose());
	const modelRegistry = new ModelRegistry(runtime);
	for (const { name, config } of loaded.runtime.pendingProviderRegistrations) {
		modelRegistry.registerProvider(name, config);
	}
	const tool = loaded.extensions.find((ext) => ext.tools.has("web_search"))?.tools.get("web_search")?.definition;
	assert.ok(tool);
	const model = modelRegistry.find("work-proxy", "gpt-5.5");
	assert.ok(model);
	assert.equal(model.api, "cliproxyapi-codex-responses");
	const result = await tool.execute("test", { query: "today" }, undefined, undefined, {
		modelRegistry,
		model: modelRegistry.getAll().find((m) => m.provider === "openai"),
	} as ExtensionToolContext);
	assert.deepEqual(result.structuredContent, { query: "today", text: "CLI result", sources: [] });
	assert.deepEqual(paths, ["/proxy/v1/models?client_version=pi", "/proxy/backend-api/codex/responses"]);
});
