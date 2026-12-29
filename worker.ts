import {
	arr,
	type Context,
	contribute,
	defineFacet,
	described,
	forbidden,
	obj,
	opt,
	str,
	until,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type Agent, chord } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	defineTool,
	type HeldThing,
	type InterfaceHeld,
	managedPart,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SearchTools, SWITCHES, TITLE } from "./contract.ts";
import { webSearchPlugin } from "./plugin.ts";
import { isSearchModel } from "./shared/models.ts";
import { normalizeQuery, requestWebSearch, type SearchTarget } from "./shared/search.ts";

// Roam registers each account under its thing id, not under the string "cliproxyapi".
const PROVIDER_KIND = "com.acgso.cliproxyapi.provider";
type Account = InterfaceHeld<typeof ModelProvider>;

async function resolveTarget(
	workspace: WorkspaceId,
	accounts: readonly Account[],
	current: Agent["model"],
	requested: string | undefined,
	context: Context,
): Promise<SearchTarget> {
	// Keep the model definition and authorization on the same account. Never retry a
	// failed request with a different account's credentials or destination.
	const active = accounts.find(({ thing }) => thing === current?.provider);
	const account = active ?? accounts.at(-1);
	if (!account) throw new Error("No CLIProxyAPI provider. Configure pi-roam-cliproxyapi-provider here first.");
	const { ref, thing } = account;
	return chord(async (ctx) => {
		if (ref.state.value.kind !== "live" || !ref.authorize || ref.info.value.status !== "signedIn") {
			throw forbidden("Sign in to the CLIProxyAPI provider and allow this session to use it.");
		}
		const catalog = await ref.models.watch(ctx);
		const rows = catalog.value.rows;
		await catalog.stop();
		const model =
			requested !== undefined
				? rows.find((row) => row.model === requested)?.model
				: ((active && rows.find((row) => row.model === current?.modelId)?.model) ??
					rows.find((row) => isSearchModel(row.model))?.model ??
					rows[0]?.model);
		if (!model) throw new Error("CLIProxyAPI search model unavailable. Check the provider's model list.");

		const models = withTicks(await ctx.get(SessionModels, { workspace, agents: "own" }), "worker");
		if (!models) throw forbidden("CLIProxyAPI models are not available to this worker.");
		// A new catalog hold can precede the server's permissions and model rows.
		await until(models.complete, Boolean, withAbortSignal(AbortSignal.timeout(10_000), ctx));
		const definition = await models.definition({ provider: thing, model }, ctx);
		if (
			!definition ||
			typeof definition !== "object" ||
			!("provider" in definition) ||
			definition.provider !== "cliproxyapi" ||
			!("id" in definition) ||
			definition.id !== model ||
			!("baseUrl" in definition) ||
			typeof definition.baseUrl !== "string"
		) {
			throw new Error("CLIProxyAPI model definition unavailable. Refresh the provider's models.");
		}
		const use = ref.state.value.kind === "live" ? withTicks(ref, "use") : undefined;
		if (!use) throw forbidden("CLIProxyAPI provider access was withdrawn.");
		const { auth, env } = await use.authorize({}, ctx);
		const tier = "cpaFast" in definition && definition.cpaFast ? env?.CLIPROXYAPI_SERVICE_TIER : undefined;
		return {
			id: model,
			baseUrl: auth.baseUrl || definition.baseUrl,
			apiKey: auth.apiKey,
			headers: { "OpenAI-Beta": "responses=experimental", ...auth.headers },
			serviceTier: tier === "priority" || tier === "ultrafast" ? tier : undefined,
		};
	}, context);
}

function searchTool(workspace: WorkspaceId, accounts: () => readonly Account[]) {
	return defineTool({
		name: "web_search",
		direct: true,
		replay: "safe",
		description: "Search the web through CLIProxyAPI for current information and return a summary with sources.",
		parameters: obj({
			query: described(str({ min: 1 }), "Keywords or question to look up online"),
			model: opt(described(str({ min: 1 }), "Optional model id listed by the selected CLIProxyAPI provider")),
		}),
		structuredOutputSchema: obj({
			query: str(),
			text: str(),
			sources: arr(obj({ url: str(), title: opt(str()) })),
		}),
		async execute({ query, model }, api, context) {
			const trimmed = normalizeQuery(query);
			const current = (await api.agent(context)).model;
			const target = await resolveTarget(workspace, accounts(), current, model, context);
			const { output } = await requestWebSearch({
				query: trimmed,
				target,
				signal: context.abortSignal,
				onUpdate: ({ content }) => api.output(`${content.map((part) => part.text).join("\n")}\n`),
			});
			return { output: [{ type: "text", text: output.text }], structuredOutput: output };
		},
	});
}

export default defineFacet((host, self) => {
	switchesTools(self, SearchTools, { names: SWITCHES, seed: TITLE, description: "Manage CLIProxyAPI web search." });
	contribute(host, webSearchPlugin.id("search"), (object) => {
		const accounts = object.writable<readonly Account[]>([]);
		thingHarness(object, ModelProvider, (held) => {
			accounts.set(held.filter((h) => h.kind === PROVIDER_KIND && h.granted.has("use")));
			return {};
		});

		// Only advertise the direct tool with a provider and an enabled workspace switch.
		let nearest: HeldThing<typeof SearchTools> | undefined;
		thingHarness(object, SearchTools, (held, { here }) => {
			const selected = held.at(-1);
			nearest = selected;
			const use = withTicks(selected?.ref, "use");
			if (!selected || !use) return {};
			const off = use.disabled.value;
			const tool = searchTool(here.info.value.workspace, () => {
				const live = selected.ref.state.value.kind === "live" ? withTicks(selected.ref, "use") : undefined;
				if (nearest !== selected || !live || live.disabled.value.includes("web_search")) {
					throw forbidden("CLIProxyAPI web search is disabled here.");
				}
				return accounts.value;
			});
			return {
				...managedPart(off),
				tools: accounts.value.length && !off.includes("web_search") ? [tool] : [],
				again: againAll(
					againWhen([use.disabled], (value) => value.join(",")),
					againWhen([accounts], (value) => value.length > 0),
				),
			};
		});
	});
});
