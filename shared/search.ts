import { resolveResponsesEndpoint } from "./endpoint.ts";
import { consumeSseStream, type SseEvent } from "./sse.ts";

// Resolved by the host for one request. No provider SDK or credential storage in this module.
export type SearchTarget = {
	id: string;
	baseUrl: string;
	apiKey?: string;
	headers?: Record<string, string | null>;
	serviceTier?: "priority" | "ultrafast";
};

export type SearchOutput = {
	query: string;
	text: string;
	sources: { url: string; title?: string }[];
};

export interface SearchProgressUpdate {
	content: Array<{ type: "text"; text: string }>;
	details: Record<string, unknown>;
}

export const SEARCH_INSTRUCTIONS =
	"You are a web search assistant. Search the web to find accurate, up-to-date information for the user's query. Provide a comprehensive summary with all relevant details, numbers, dates, and sources.";

export function buildSearchInstructions(referenceDate = new Date()): string {
	const dateStr = referenceDate.toISOString().slice(0, 10);
	return `${SEARCH_INSTRUCTIONS}\nCurrent reference date: ${dateStr}. Use this reference date to ground relative time expressions (such as today, yesterday, recent, latest, or this year) and ensure search queries and results remain up to date.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractErrorMessage(payload: unknown, defaultMsg: string): string {
	if (!isRecord(payload)) return defaultMsg;
	const error = isRecord(payload.error) ? payload.error : undefined;
	if (error && typeof error.message === "string" && error.message.trim()) {
		return error.message.trim();
	}
	if (typeof payload.message === "string" && payload.message.trim()) {
		return payload.message.trim();
	}
	return defaultMsg;
}

// Sources may arrive before their titles, on the search action or on message annotations.
function collectSources(items: unknown, sources: Map<string, string>): void {
	if (!Array.isArray(items)) return;
	for (const item of items) {
		if (!isRecord(item) || typeof item.url !== "string") continue;
		const url = item.url.trim();
		const title = typeof item.title === "string" ? item.title.trim() : "";
		if (url && (!sources.has(url) || (!sources.get(url) && title))) sources.set(url, title);
	}
}

function collectItem(item: unknown, sources: Map<string, string>, text: string[]): void {
	if (!isRecord(item)) return;
	if (item.type === "web_search_call" && isRecord(item.action)) {
		collectSources(item.action.sources, sources);
	} else if (item.type === "message" && Array.isArray(item.content)) {
		for (const part of item.content) {
			if (!isRecord(part)) continue;
			collectSources(part.annotations, sources);
			if ((part.type === "output_text" || part.type === "text") && typeof part.text === "string") {
				text.push(part.text);
			}
		}
	}
}

export function normalizeQuery(query: string): string {
	const trimmed = query.trim();
	if (!trimmed) throw new Error("web_search requires a non-empty query");
	return trimmed;
}

export async function requestWebSearch(options: {
	query: string;
	target: SearchTarget;
	signal?: AbortSignal;
	onUpdate?: (update: SearchProgressUpdate) => void;
	fetchFn?: typeof fetch;
	now?: Date;
}): Promise<{ output: SearchOutput; rawUsage: unknown }> {
	const { query, target, signal, onUpdate, fetchFn = fetch, now = new Date() } = options;
	signal?.throwIfAborted();
	const endpoint = resolveResponsesEndpoint(target.baseUrl);
	const headers: Record<string, string> = {
		"content-type": "application/json",
		accept: "text/event-stream",
	};
	for (const [name, value] of Object.entries(target.headers ?? {})) {
		if (value === null) delete headers[name.toLowerCase()];
		else headers[name.toLowerCase()] = value;
	}
	if (!headers.authorization?.trim() && target.apiKey?.trim()) {
		headers.authorization = `Bearer ${target.apiKey}`;
	}
	if (!headers.authorization?.trim()) {
		throw new Error("CLIProxyAPI has no credentials. Sign in to the CLIProxyAPI provider first.");
	}

	// Gateways can echo credentials in HTTP and streaming errors. Never put them in the transcript.
	function failure(data: unknown, fallback: string): Error {
		let message = extractErrorMessage(data, fallback);
		for (const value of [
			target.apiKey,
			headers.authorization?.replace(/^Bearer\s+/i, ""),
			...Object.values(target.headers ?? {}),
		]) {
			if (value) message = message.replaceAll(value, "[redacted]");
		}
		return new Error(`Web search failed: ${message}`);
	}

	onUpdate?.({
		content: [{ type: "text", text: `Starting web search (${target.id})...` }],
		details: { model: target.id, phase: "starting" },
	});

	const requestBody = {
		model: target.id,
		input: [
			{
				role: "user",
				content: [{ type: "input_text", text: query }],
			},
		],
		instructions: buildSearchInstructions(now),
		tools: [{ type: "web_search" }],
		stream: true,
		store: false,
		...(target.serviceTier ? { service_tier: target.serviceTier } : {}),
	};

	let response: Response;
	try {
		response = await fetchFn(endpoint, {
			method: "POST",
			redirect: "error",
			headers,
			body: JSON.stringify(requestBody),
			signal,
		});
	} catch {
		signal?.throwIfAborted();
		// A fetch error can include an invalid header value, so never forward its raw message.
		throw new Error("Web search failed: could not reach CLIProxyAPI. Check the provider address and network.");
	}

	if (!response.ok) {
		let payload: unknown;
		try {
			payload = await response.json();
		} catch {
			// Non-JSON errors report only the HTTP status.
		}
		throw failure(payload, `HTTP ${response.status}`);
	}

	if (!response.body) {
		throw new Error("Web search streaming response has no body");
	}

	let outputText = "";
	const messageParts: string[] = [];
	const sourcesMap = new Map<string, string>();
	let rawUsage: unknown;
	let lastPhase = "";
	let lastDeltaUpdateTime = 0;
	const DELTA_THROTTLE_MS = 100;

	await consumeSseStream(
		response.body,
		({ event, data }: SseEvent) => {
			const eventType = isRecord(data) && typeof data.type === "string" ? data.type : event;

			if (eventType === "response.failed" || eventType === "error") {
				throw failure(isRecord(data) ? (data.response ?? data) : data, "Web search response failed");
			}

			if (eventType === "response.web_search_call.searching") {
				if (lastPhase !== "searching") {
					lastPhase = "searching";
					onUpdate?.({
						content: [{ type: "text", text: `Searching the web for ${query}...` }],
						details: { phase: "searching", model: target.id },
					});
				}
			} else if (eventType === "response.web_search_call.completed") {
				if (lastPhase !== "analyzing") {
					lastPhase = "analyzing";
					onUpdate?.({
						content: [{ type: "text", text: "Analyzing search results..." }],
						details: { phase: "analyzing", model: target.id },
					});
				}
			} else if (eventType === "response.output_text.delta") {
				if (isRecord(data) && typeof data.delta === "string") {
					outputText += data.delta;
					const now = Date.now();
					if (now - lastDeltaUpdateTime >= DELTA_THROTTLE_MS) {
						lastDeltaUpdateTime = now;
						onUpdate?.({
							content: [
								{
									type: "text",
									text: `Summarizing results (${outputText.length} chars)...`,
								},
							],
							details: {
								phase: "generating",
								chars: outputText.length,
								model: target.id,
							},
						});
					}
				}
			} else if (eventType === "response.output_text.done") {
				if (isRecord(data) && typeof data.text === "string" && !outputText) {
					outputText = data.text;
				}
				onUpdate?.({
					content: [
						{
							type: "text",
							text: `Summarizing results (${outputText.length} chars)...`,
						},
					],
					details: {
						phase: "generating",
						chars: outputText.length,
						model: target.id,
					},
				});
			} else if (eventType === "response.output_item.done" && isRecord(data)) {
				collectItem(data.item ?? data, sourcesMap, messageParts);
			} else if (eventType === "response.content_part.done" && isRecord(data) && isRecord(data.part)) {
				collectSources(data.part.annotations, sourcesMap);
			} else if (eventType === "response.completed") {
				const res = isRecord(data) && isRecord(data.response) ? data.response : data;
				if (!isRecord(res)) return;
				if (res.status === "failed" || res.error) throw failure(res, "Web search response failed");
				rawUsage = res.usage;
				if (Array.isArray(res.output)) {
					// Some gateways send only this final snapshot; others repeat earlier deltas here.
					const completed: string[] = [];
					for (const item of res.output) collectItem(item, sourcesMap, completed);
					if (!outputText) outputText = completed.join("");
				}
			}
		},
		signal,
	);

	let finalText = outputText.trim() || messageParts.join("").trim();
	if (!finalText) {
		throw new Error("Web search completed without any search result text");
	}

	if (sourcesMap.size > 0 && !finalText.includes("http://") && !finalText.includes("https://")) {
		const sourceLines = Array.from(sourcesMap.entries())
			.slice(0, 8)
			.map(([url, title], index) => `${index + 1}. [${title || url}](${url})`);
		finalText += `\n\n## Sources\n${sourceLines.join("\n")}`;
	}

	return {
		output: {
			query,
			text: finalText,
			sources: Array.from(sourcesMap, ([url, title]) => ({ url, ...(title ? { title } : {}) })),
		},
		rawUsage,
	};
}
