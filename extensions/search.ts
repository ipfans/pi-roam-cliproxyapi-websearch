import { type Api, calculateCost, type Model, type Usage } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { normalizeQuery, requestWebSearch, type SearchProgressUpdate } from "../shared/search.ts";
import { selectSearchModel } from "./model-selector.ts";

export { buildSearchInstructions, SEARCH_INSTRUCTIONS } from "../shared/search.ts";

export interface StandardCostRequest {
	providerId: string;
	modelId: string;
	signal?: AbortSignal;
	cost?: Promise<Model<Api>["cost"] | undefined>;
}

export const WebSearchOutputSchema = Type.Object({
	query: Type.String({ description: "The trimmed search query" }),
	text: Type.String({ description: "Search summary, including any appended source links" }),
	sources: Type.Array(
		Type.Object({
			url: Type.String(),
			title: Type.Optional(Type.String()),
		}),
		{ description: "All unique sources reported by the search response" },
	),
});

export type WebSearchOutput = Static<typeof WebSearchOutputSchema>;
export type WebSearchSource = WebSearchOutput["sources"][number];

export interface WebSearchResult {
	content: Array<{ type: "text"; text: string }>;
	structuredContent: WebSearchOutput;
	details: Record<string, unknown>;
	usage?: Usage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Mirrors pi-ai's Responses usage mapping so nested search requests count toward session totals.
// Invalid billing metadata is omitted rather than converted into zero usage.
function toUsage(raw: unknown, model: Model<Api>): Usage | undefined {
	if (!isRecord(raw)) return undefined;
	const {
		input_tokens: input,
		output_tokens: output,
		input_tokens_details: inputDetails = {},
		output_tokens_details: outputDetails = {},
		total_tokens: reportedTotal,
	} = raw;
	if (!isRecord(inputDetails) || !isRecord(outputDetails)) return undefined;
	const { cached_tokens: cacheRead = 0, cache_write_tokens: cacheWrite = 0 } = inputDetails;
	const { reasoning_tokens: reasoning = 0 } = outputDetails;
	const isTokenCount = (value: unknown): value is number =>
		typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
	if (
		!isTokenCount(input) ||
		!isTokenCount(output) ||
		!isTokenCount(cacheRead) ||
		!isTokenCount(cacheWrite) ||
		!isTokenCount(reasoning)
	) {
		return undefined;
	}
	const totalTokens = reportedTotal === undefined ? input + output : reportedTotal;
	if (!isTokenCount(totalTokens)) return undefined;
	const usage: Usage = {
		// Responses input_tokens includes cached and cache-write tokens.
		input: Math.max(0, input - cacheRead - cacheWrite),
		output,
		cacheRead,
		cacheWrite,
		reasoning,
		totalTokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	calculateCost(model, usage);
	return usage;
}

export async function executeWebSearch(options: {
	query: string;
	ctx: ExtensionContext;
	searchModelId?: string;
	getStandardCost?: (model: Model<Api>, signal?: AbortSignal) => Promise<Model<Api>["cost"] | undefined>;
	signal?: AbortSignal;
	onUpdate?: (update: SearchProgressUpdate) => void;
	fetchFn?: typeof fetch;
	now?: Date;
}): Promise<WebSearchResult> {
	const { ctx, searchModelId, getStandardCost, signal } = options;
	const query = normalizeQuery(options.query);
	signal?.throwIfAborted();
	const startTime = Date.now();

	const targetModel = selectSearchModel(ctx, searchModelId);
	const auth = await ctx.modelRegistry.getApiKeyAndHeaders(targetModel);
	if (!auth.ok) {
		throw new Error(auth.error || `Failed to resolve auth for ${targetModel.id}`);
	}

	const baseUrl = auth.baseUrl || targetModel.baseUrl;
	if (!baseUrl) {
		throw new Error(`No baseUrl available for model ${targetModel.provider}/${targetModel.id}`);
	}

	// This request never sends service_tier: "priority". Codex response tiers are not reliable.
	let standardCost: Model<Api>["cost"] | undefined;
	try {
		standardCost = await getStandardCost?.(targetModel, signal);
	} catch {
		// Pricing is optional: lookup failures must not prevent searching.
	}
	signal?.throwIfAborted();

	const { output, rawUsage } = await requestWebSearch({
		query,
		target: { id: targetModel.id, baseUrl, apiKey: auth.apiKey, headers: auth.headers },
		signal,
		onUpdate: options.onUpdate,
		fetchFn: options.fetchFn,
		now: options.now,
	});
	let usage: Usage | undefined;
	if (standardCost) {
		try {
			usage = toUsage(rawUsage, { ...targetModel, cost: standardCost });
		} catch {
			// Optional billing failures must not discard search results or trigger a retry.
		}
	}
	return {
		content: [{ type: "text", text: output.text }],
		structuredContent: output,
		details: {
			model: targetModel.id,
			provider: targetModel.provider,
			query: output.query,
			sourcesCount: output.sources.length,
			durationMs: Date.now() - startTime,
		},
		...(usage ? { usage } : {}),
	};
}
