import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadUploadUtils() {
  const source = readFileSync(path.join(frontendDir, "src", "uploadUtils.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new vm.Script(compiled).runInContext(vm.createContext({ module: mod, exports: mod.exports }));
  return mod.exports;
}

test("upload validation accepts valid OpenAPI JSON/YAML and blocks malformed, empty, or oversized files", () => {
  const { validateUploadedSpecFile, MAX_UPLOAD_BYTES } = loadUploadUtils();

  const validJson = validateUploadedSpecFile(
    "baseline.json",
    120,
    '{"openapi":"3.1.0","info":{"title":"A","version":"1"},"paths":{}}'
  );
  assert.equal(validJson.valid, true);

  const validYaml = validateUploadedSpecFile(
    "proposed.yml",
    80,
    "openapi: 3.0.3\ninfo:\n  title: A\n  version: '1'\npaths: {}\n"
  );
  assert.equal(validYaml.valid, true);

  const badExt = validateUploadedSpecFile("notes.txt", 10, "hello");
  assert.equal(badExt.valid, false);
  assert.ok(badExt.error.includes("Unsupported file type"));

  const empty = validateUploadedSpecFile("empty.yaml", 0, "   ");
  assert.equal(empty.valid, false);
  assert.ok(empty.error.includes("empty"));

  const tooBig = validateUploadedSpecFile("huge.json", MAX_UPLOAD_BYTES + 1, "{}");
  assert.equal(tooBig.valid, false);
  assert.ok(tooBig.error.includes("2 MB"));

  const badJson = validateUploadedSpecFile("broken.json", 30, '{"openapi": "3.1.0",');
  assert.equal(badJson.valid, false);
  assert.ok(badJson.error.includes("Invalid JSON"));

  const arrayJson = validateUploadedSpecFile("array.json", 10, "[1, 2, 3]");
  assert.equal(arrayJson.valid, false);
  assert.ok(arrayJson.error.includes("OpenAPI object"));
});
