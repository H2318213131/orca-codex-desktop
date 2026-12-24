import { build } from "esbuild";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { isBuiltin } from "node:module";
import assert from "node:assert/strict";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "plugin/runtime");
const result = await build({
  absWorkingDir: root,
  entryPoints: ["provider/desktop.ts"],
  outfile: join(out, "provider.cjs"),
  bundle: true,
  write: false,
  platform: "node",
  target: "node24",
  metafile: true,
  format: "cjs",
  minify: true,
  legalComments: "inline",
  external: ["bufferutil", "utf-8-validate"],
});
assert.equal(result.outputFiles.length, 1);
const output = Object.values(result.metafile.outputs)[0];
for (const dep of output.imports)
  assert(isBuiltin(dep.path) || ["bufferutil", "utf-8-validate"].includes(dep.path), dep.path);
const licenses = new Map();
for (const source of Object.keys(output.inputs)) {
  if (!source.startsWith("node_modules/")) {
    assert(source.startsWith("provider/"), "Non-plugin input " + source);
    continue;
  }
  let dir = dirname(resolve(root, source));
  while (!existsSync(join(dir, "LICENSE")) && !existsSync(join(dir, "LICENSE.md"))) {
    assert.notEqual(dir, dirname(dir));
    dir = dirname(dir);
  }
  const pkg = JSON.parse(readFileSync(join(dir, "package.json")));
  assert(["ws", "zod"].includes(pkg.name), pkg.name);
  const name = existsSync(join(dir, "LICENSE")) ? "LICENSE" : "LICENSE.md";
  licenses.set(pkg.name + " " + pkg.version, readFileSync(join(dir, name), "utf8"));
}
const bytes = result.outputFiles[0].contents;
assert(bytes.length < 1024 * 1024);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "provider.cjs"), bytes);
writeFileSync(
  join(out, "NOTICE.txt"),
  [
    readFileSync(join(root, "LICENSE"), "utf8"),
    ...[...licenses].sort().map(([k, v]) => k + "\n" + v),
  ].join("\n\n"),
);
console.log("Bundled", bytes.length, "bytes.", [...licenses.keys()]);
