// Load the released ipfans provider beside our worker. Only the HTTP gateway and
// the model issuing tool calls are stand-ins; sign-in, grants and discovery are real.
import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, until } from "@earendil-works/pi-roam/v1";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { CLIProxyAPI } from "pi-roam-cliproxyapi-provider/contract";
import { SearchTools } from "../../contract.ts";

it("uses the held Roam provider from another model, including key changes and workspace switches", async (t) => {
	let key = "first-test-key";
	const requests: { model: string; tools: unknown[]; service_tier?: string; input: unknown[] }[] = [];
	const proxy = createServer(async (req, res) => {
		if (req.headers.authorization !== `Bearer ${key}`) return res.writeHead(401).end();
		if (req.url === "/prefix/v1/models?client_version=pi") {
			return res.end(
				JSON.stringify({ models: [{ slug: "alpha" }, { slug: "gpt-5.5", service_tiers: ["priority"] }] }),
			);
		}
		if (req.method !== "POST" || req.url !== "/prefix/backend-api/codex/responses") return res.writeHead(404).end();
		let body = "";
		for await (const chunk of req) body += chunk;
		requests.push(JSON.parse(body));
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		res.write('data: {"type":"response.output_text.delta","delta":"News"}\n\n');
		res.end(
			'data: {"type":"response.completed","response":{"output":[{"type":"web_search_call","action":{"sources":[{"url":"https://example.org","title":"Site"}]}}]}}\n\n',
		);
	});
	proxy.listen(0, "127.0.0.1");
	await once(proxy, "listening");
	t.after(() => proxy.close());
	const addr = proxy.address();
	assert.ok(addr && typeof addr !== "string");
	const address = `http://127.0.0.1:${addr.port}/prefix/v1`;

	const root = await mkdtemp(join(tmpdir(), "roam-websearch-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const plugin = join(root, "test-websearch");
	const provider = join(root, "provider");
	for (const file of [
		"plugin.ts",
		"plugin.json",
		"contract.ts",
		"worker.ts",
		"server.ts",
		"web.tsx",
		"package.json",
		"shared",
	]) {
		await cp(file, join(plugin, file), { recursive: true });
	}
	await cp("node_modules/pi-roam-cliproxyapi-provider", provider, { recursive: true });
	const plugins = [plugin, provider];
	const server = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(
		server,
		{ plugins: [...plugins, builtInPlugin("providers"), builtInPlugin("mentions")] },
		context,
	).catch(async (error) => {
		await server.close(context);
		throw error;
	});
	t.after(async () => {
		try {
			await h.close(context);
		} finally {
			await server.close(context);
		}
	});
	const maker = await owner(server, context);
	const by = { kind: "person", person: maker.person } as const;
	const workspace = h.workspace;
	async function ask(name: string, args: Record<string, string>) {
		h.respond([
			fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done")]),
		]);
		assert.equal((await h.ask("Search", within("tool call", context))).status, "done");
		return h.results().at(-1)!;
	}
	const missing = await ask("web_search", { query: "not configured" });
	assert.equal(missing.isError, true);
	assert.equal(requests.length, 0);

	const signIn = (thing?: IdOf<typeof CLIProxyAPI>) =>
		server.host.root(
			async (ctx) => {
				const login = await ctx.get(CredentialSignIn, {});
				const held = thing ? await ctx.get(CLIProxyAPI.contract, { workspace, thing }) : undefined;
				const attempt = held
					? await held.startSignIn!({}, ctx)
					: await login.start({ flow: flowOf(CLIProxyAPI), method: "api_key" }, ctx);
				const state = await until(
					login.attempt,
					(s) => s?.status === "working" && !!s.prompt,
					within("key prompt", ctx),
				);
				assert.ok(state?.status === "working" && state.prompt?.type === "secret");
				await login.answer({ prompt: state.prompt.prompt, value: key }, ctx);
				await until(login.attempt, (s) => s?.status === "done", within("sign in", ctx));
				if (held) {
					await held.signInAgain!({ attempt }, ctx);
					await held.setTier!({ tier: "priority" }, ctx);
				}
				return attempt;
			},
			context,
			{ principal: maker },
		);
	const attempt = await signIn();
	const account = await server.host.root(async (ctx) => {
		const vault = await ctx.get(OneThing, { kind: ids.kind("pi.secrets.file") });
		await until(vault.thing, Boolean, within("test vault", ctx));
		const result = await makeThing(
			await ctx.get(Things, {}),
			CLIProxyAPI,
			{
				workspace,
				by,
				name: "Not the provider id",
				input: { address, attempt },
			},
			ctx,
		);
		return result.thing;
	}, context);
	await h.held(account, (held) => held.granted.has("use"), within("provider held", context));
	const first = await ask("web_search", { query: "  news  " });
	assert.deepEqual(first, {
		tool: "web_search",
		isError: false,
		text: "News\n\n## Sources\n1. [Site](https://example.org)",
	});
	assert.deepEqual(requests[0]?.tools, [{ type: "web_search" }]);
	assert.deepEqual(requests[0]?.input, [{ role: "user", content: [{ type: "input_text", text: "news" }] }]);
	assert.equal(requests[0]?.model, "gpt-5.5");
	assert.equal(requests[0]?.service_tier, undefined);

	key = "replacement-test-key";
	await signIn(account);
	const script = await ask("codemode", {
		code: 'return (await tools.web_search({ query: "again" })).sources[0].url;',
	});
	assert.equal(script.isError, false, script.text);
	assert.match(script.text, /https:\/\/example.org/);
	assert.equal(requests[1]?.service_tier, "priority");
	assert.equal((await ask("web_search", { query: "override", model: "alpha" })).isError, false);
	assert.equal(requests[2]?.model, "alpha");
	assert.equal(requests[2]?.service_tier, undefined);
	assert.equal((await ask("web_search", { query: "wrong", model: "unknown" })).isError, true);

	const off = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				SearchTools,
				{
					workspace,
					by,
					name: "No searches here",
					input: { disabled: ["web_search"] },
				},
				ctx,
			),
		context,
	);
	await h.held(off.thing, (held) => held.granted.has("use"), within("override held", context));
	assert.equal((await ask("web_search", { query: "disabled" })).isError, true);
	assert.equal(requests.length, 3);
	assert.deepEqual(h.errors, []);
	assert.deepEqual(server.errors, []);
});
