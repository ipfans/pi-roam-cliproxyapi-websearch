import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { webSearchPlugin } from "./plugin.ts";

export const SWITCHES = ["web_search"] as const;
export const TITLE = "CLIProxyAPI Web Search";
export const SearchTools = webSearchPlugin.thing("tools", toolSwitches(SWITCHES, TITLE));
