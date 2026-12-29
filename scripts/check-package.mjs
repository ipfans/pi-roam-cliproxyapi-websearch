import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";

// Validate the unpacked npm artifact, not the source checkout.
const root = resolve(process.argv[2]);
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const { name, version } = readJson(join(root, "package.json"));
const lock = readJson("package-lock.json");
assert.equal(name, "@ipfans/pi-roam-cliproxyapi-websearch");
assert.equal(readJson(join(root, "plugin.json")).version, version);
for (const entry of [lock, lock.packages[""]]) {
	assert.equal(entry.name, name);
	assert.equal(entry.version, version);
}
if (process.env.GITHUB_EVENT_NAME === "push") {
	assert.equal(process.env.GITHUB_REF_NAME, `v${version}`, "Tag must match the package version");
}
for (const readme of ["README.md", "README-zh-Hans.md"]) {
	const text = readFileSync(join(root, readme), "utf8");
	assert.ok(text.includes(`pi install npm:${name}`));
	assert.ok(text.includes(`pi-roam plugin install npm:${name}`));
}
const loaded = await discoverAndLoadExtensions([root], root, join(root, "agent"));
assert.deepEqual(loaded.errors, []);
assert.equal(loaded.extensions.length, 1);
assert.ok(loaded.extensions[0].tools.has("web_search"));
assert.ok(loaded.extensions[0].commands.has("websearch-model"));
console.log(`${name}@${version}: package, plugin, lockfile and CLI entry point verified.`);
