import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

// npm version updates the package and lockfile first. Keep the manifest's formatting.
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const manifest = readFileSync("plugin.json", "utf8");
const updated = manifest.replace(/"version": "[^"]+"/, `"version": "${version}"`);
assert.equal(JSON.parse(updated).version, version);
writeFileSync("plugin.json", updated);
if ((process.env.npm_config_git_tag_version ?? "true") === "true") {
	execFileSync("git", ["add", "--", "plugin.json"]);
}
