import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, SearchIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SearchTools, SWITCHES, TITLE } from "./contract.ts";
import { webSearchPlugin } from "./plugin.ts";

const messages = webSearchPlugin.messages({
	en: {
		title: TITLE,
		note: "Agents can search the web using a CLIProxyAPI model provider they may use here.",
		hidden: "Agents here and below cannot search through CLIProxyAPI.",
		search: "Search the web",
	},
	"zh-Hans": {
		title: "CLIProxyAPI 网络搜索",
		note: "智能体通过此处有权使用的 CLIProxyAPI 模型提供商搜索网络。",
		hidden: "此处及下级工作区的智能体无法通过 CLIProxyAPI 搜索网络。",
		search: "搜索网络",
	},
});

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, SearchTools, {
		makeRow: CheckRow,
		icon: SearchIcon,
		title: messages.message("title"),
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		switches: SWITCHES,
		labels: { web_search: { label: messages.message("search") } },
	});
});
