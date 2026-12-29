import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SearchTools, SWITCHES } from "./contract.ts";
import { webSearchPlugin } from "./plugin.ts";

const switches = webSearchPlugin.thingValue(SearchTools, "switches", switchesValue(SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, SearchTools, SWITCHES, switches);
});
