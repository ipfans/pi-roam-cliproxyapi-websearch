export const BUILTIN_SEARCH_MODEL_RULES: ReadonlyArray<string | RegExp> = [
	"gemini-3.8-flash-high",
	/^gpt-5\.6-.*$/i,
	/^gpt-6(?:\.\d+)?-.*$/i,
	/^grok-.*$/i,
	/^gpt-5\.5$/i,
];

export function isSearchModel(modelId?: string): boolean {
	if (!modelId) return false;
	const normalized = modelId.trim().toLowerCase();
	return BUILTIN_SEARCH_MODEL_RULES.some((rule) =>
		typeof rule === "string" ? rule === normalized : rule.test(normalized),
	);
}
