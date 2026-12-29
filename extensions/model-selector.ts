import type { Api, Model } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isSearchModel } from "../shared/models.ts";

export { isSearchModel };
export const TARGET_PROVIDER_ID = "cliproxyapi";

// The router-for-me extension registers this API even with a custom providerId.
// Match its runtime identity, not a display name, a URL, or a file containing keys.
export function isCliProxyModel(model: Model<Api>): boolean {
	return model.api === "cliproxyapi-codex-responses" || model.provider === TARGET_PROVIDER_ID;
}

export function selectSearchModel(ctx: ExtensionContext, configuredModelId?: string): Model<Api> {
	const registry = ctx.modelRegistry;
	const active = ctx.model;
	const all = (registry.getAll?.() ?? (active ? [active] : [])).filter(isCliProxyModel);
	// Always pair fresh auth with the registry's current endpoint, not a stale session model.
	const current = all.find((m) => m.provider === active?.provider && m.id === active.id);
	if (configuredModelId) {
		const id = configuredModelId.trim().toLowerCase();
		const matching = all.filter((m) => m.id.toLowerCase() === id);
		const configured = matching.find((m) => m.provider === current?.provider) ?? matching[0];
		if (configured) return configured;
	}
	if (current) return current;
	const available = registry.getAvailable?.().filter(isCliProxyModel) ?? [];
	const pool = available.length ? available : all;
	const fallback = pool.find((m) => isSearchModel(m.id)) ?? pool[0];
	if (fallback) return fallback;
	throw new Error(
		"No CLIProxyAPI model found. Install @router-for-me/pi-cliproxyapi-provider and configure it with /login CLIProxyAPI.",
	);
}

export function getCliProxyModels(ctx: ExtensionContext): Model<Api>[] {
	const registry = ctx.modelRegistry;
	const candidate = (model: Model<Api>) => isCliProxyModel(model) && isSearchModel(model.id);
	const available = registry.getAvailable?.().filter(candidate) ?? [];
	const models = available.length ? available : registry.getAll().filter(candidate);
	const seen = new Set<string>();
	return models.filter(({ id }) => {
		const lower = id.toLowerCase();
		if (seen.has(lower)) return false;
		seen.add(lower);
		return true;
	});
}

export function sortSearchModels(models: Model<Api>[]): Model<Api>[] {
	return [...models].sort((a, b) => a.id.localeCompare(b.id));
}
