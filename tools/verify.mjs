import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (name) => readFileSync(join(root, name));
const manifest = JSON.parse(read("plugin/orca-plugin.json"));
const version = JSON.parse(read("package.json")).version;
assert.equal(manifest.id, "codex-desktop-bridge");
assert.equal(manifest.version, version);
assert.equal(manifest.execution, "trusted-worker");
assert.equal(manifest.main, "worker/main.mjs");
assert.deepEqual(manifest.capabilities, [{ kind: "settings:own" }, { kind: "notifications:show" }]);
const { settings, panels, statusBarItems, commands } = manifest.contributes;
assert.deepEqual(Object.keys(manifest.contributes).sort(), [
  "commands",
  "panels",
  "settings",
  "statusBarItems",
]);
assert.deepEqual(
  panels.map((p) => [p.id, p.ui, p.entry]),
  [["conversations", "components", "src/panel.tsx"]],
);
assert.deepEqual(
  statusBarItems.map((p) => [p.id, p.command]),
  [["connection", "codex.connect"]],
);
assert.deepEqual(
  commands.map((c) => c.id),
  ["codex.connect"],
);
for (const [key, value] of Object.entries({
  autoStartCodex: true,
  allowSend: false,
  allowSessionChanges: false,
  allowSkydive: false,
})) {
  assert.equal(settings.find((s) => s.key === key)?.default, value, key);
}
const files = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
  windowsHide: true,
})
  .split("\0")
  .filter(Boolean);
for (const f of files) {
  assert(
    !/^(?:workspace|adapter|host|launcher|native|release|tmp|\.agent|node_modules)\/|(^|\/)(?:\.env[^/]*|\.orca|auth\.json|credentials?|\.ssh|.*\.(?:log|db|sqlite|pem|pfx|key|exe|node|zip))($|\/)/i.test(
      f,
    ),
    f,
  );
  const src = join(root, f);
  assert(lstatSync(src).isFile() && realpathSync(src).startsWith(realpathSync(root) + sep), f);
  if (f.endsWith(".png")) continue;
  const value = read(f).toString();
  assert(
    !/(?:github_pat_|gh[pousr]_|sk-proj-|sk-ant-|xoxb-|AKIA)[a-zA-Z0-9_-]{14,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|Bearer [a-zA-Z0-9._-]{24,}|:\/\/[^/\s:@]+:[^/\s@]+@[A-Za-z0-9.-]+/.test(
      value,
    ),
    f,
  );
  if (/^(?:provider|plugin|docs)\//.test(f)) {
    assert(
      !/(?:\.\.\/)+workspace\/orca|Open-Codex\.cmd|activate\.py|tools\/prepare\.mjs/.test(value),
      f,
    );
  }
  if (!f.endsWith(".md")) continue;
  for (const [, link] of value.matchAll(/(?:\]\(|(?:srcset|src|href)=")([^"\s)]+)/g)) {
    if (/^(?:https?:|#)/.test(link)) continue;
    const target = relative(root, join(root, dirname(f), decodeURIComponent(link.split(/[?#]/)[0])))
      .split(sep)
      .join("/");
    assert(files.includes(target), f + " links to missing " + link);
  }
}
const name = manifest.id + "-" + version + ".zip";
const expectedUrl = "/releases/download/v" + version + "/" + name;
assert(read("README.md").toString().includes(expectedUrl));
assert(read("plugin/README.md").toString().includes(name));
const release = join(root, "release", name);
if (existsSync(release)) {
  const digest = createHash("sha256").update(readFileSync(release)).digest("hex");
  assert.equal(read("release/SHA256SUMS").toString().trim(), digest + "  " + name);
  console.log("Checked local archive", digest);
}
console.log(
  "Checked",
  files.length,
  "tracked plugin files, permissions and documentation for",
  version,
);
