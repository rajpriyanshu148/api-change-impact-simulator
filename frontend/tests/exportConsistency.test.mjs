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
const source = readFileSync(path.join(frontendDir, "src", "exportReport.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadExports() {
  const downloads = [];
  const module = { exports: {} };
  const context = vm.createContext({
    module,
    exports: module.exports,
    Blob,
    URL: {
      createObjectURL(blob) {
        context.currentBlob = blob;
        return "blob:test";
      },
      revokeObjectURL() {},
    },
    document: {
      createElement() {
        return {
          click() {
            downloads.push({ filename: this.download, blob: context.currentBlob });
          },
          remove() {},
        };
      },
      body: { appendChild() {} },
    },
  });
  new vm.Script(compiled).runInContext(context);
  return { exports: module.exports, downloads };
}

test("all three export formats stay consistent, escape scripts, and do not mutate input", async () => {
  const { exports, downloads } = loadExports();
  const data = {
    gate: "BLOCK_RELEASE",
    metadata: {
      api_title: 'Payments <script>alert("xss")</script> API',
      baseline_version: "1.0",
      proposed_version: "2.0",
      endpoints_scanned: 3,
      total_changes: 1,
      analyzed_at: "2026-12-17T02:50:00Z",
      duration_ms: 1.42,
      counts: { breaking: 1, potentially_breaking: 0, non_breaking: 0 },
    },
    report: {
      risk: {
        release_score: 70,
        changes: [{ score: 70, base_points: 30, direct_points: 25, downstream_points: 15 }],
      },
      input: {
        changes: [{
          endpoint: "GET /invoices/{id}",
          field: "amount",
          classification: "potentially_breaking",
          rule_id: "RESP-TYPE-CHANGE-001",
          impacts: [{
            consumer_id: "portal",
            consumer_name: "Web <Portal>",
            status: "confirmed_direct",
          }],
        }],
      },
      explanations: [{
        statements: [{ text: "The amount type changed.", evidence_id: "CHANGE-1" }],
      }],
    },
  };
  const originalSnapshot = JSON.stringify(data);

  exports.exportAsJson(data);
  exports.exportAsMarkdown(data);
  exports.exportAsHtml(data);

  assert.equal(downloads.length, 3);
  const jsonText = await downloads[0].blob.text();
  const mdText = await downloads[1].blob.text();
  const htmlText = await downloads[2].blob.text();

  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.report.risk.release_score, 70);
  assert.equal(parsed.gate, "BLOCK_RELEASE");
  assert.ok(mdText.includes("**Release Risk Score:** **70/100**"));
  assert.ok(mdText.includes("**Breakdown:** Base +30, Direct +25, Downstream +15"));
  assert.ok(mdText.includes("**Analyzed At:** 2026-12-17T02:50:00Z"));
  assert.ok(htmlText.includes("BLOCK_RELEASE · 70/100"));
  assert.ok(htmlText.includes("Base +30 / Direct +25 / Downstream +15"));
  assert.ok(!htmlText.includes("<script>"));
  assert.ok(htmlText.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.equal(JSON.stringify(data), originalSnapshot);
});
