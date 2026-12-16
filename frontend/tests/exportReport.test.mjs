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

function reportFixture() {
  if (process.env.API_WORKFLOW_REPORT) {
    return JSON.parse(readFileSync(process.env.API_WORKFLOW_REPORT, "utf8"));
  }
  return {
    gate: "BLOCK_RELEASE",
    metadata: {
      api_title: "Billing & Payments API",
      baseline_version: "1.0",
      proposed_version: "2.0",
      endpoints_scanned: 3,
      total_changes: 1,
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
}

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
      createElement(tag) {
        assert.equal(tag, "a");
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

test("JSON export downloads the complete analysis report", async () => {
  const { exports, downloads } = loadExports();
  const data = reportFixture();
  exports.exportAsJson(data);

  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, "billing-payments-api-impact-report.json");
  assert.equal(downloads[0].blob.type, "application/json");
  assert.deepEqual(JSON.parse(await downloads[0].blob.text()), data);
});

test("Markdown export includes gate, score, change, consumer, and evidence", async () => {
  const { exports, downloads } = loadExports();
  const data = reportFixture();
  exports.exportAsMarkdown(data);

  assert.equal(downloads[0].filename, "billing-payments-api-impact-report.md");
  assert.equal(downloads[0].blob.type, "text/markdown");
  const markdown = await downloads[0].blob.text();
  const change = data.report.input.changes[0];
  const impact = change.impacts[0];
  const statement = data.report.explanations[0].statements[0];
  for (const content of [
    `# API Change Impact Report — ${data.metadata.api_title}`,
    `**Release Risk Score:** **${data.report.risk.release_score}/100**`,
    `**Release Gate:** \`${data.gate}\``,
    `\`${change.rule_id}\``,
    "Downstream impact: +5 per additional potential downstream consumer (cap 15).",
    "Potentially breaking",
    `${impact.consumer_name} (\`${impact.consumer_id}\`): **${impact.status}**`,
    `${statement.text} (\`${statement.evidence_id}\`)`,
  ]) {
    assert.ok(markdown.includes(content), `Markdown export is missing: ${content}`);
  }
});

test("HTML export escapes user data and retains report details", async () => {
  const { exports, downloads } = loadExports();
  const data = reportFixture();
  exports.exportAsHtml(data);

  assert.equal(downloads[0].filename, "billing-payments-api-impact-report.html");
  assert.equal(downloads[0].blob.type, "text/html");
  const html = await downloads[0].blob.text();
  const change = data.report.input.changes[0];
  const impact = change.impacts[0];
  const statement = data.report.explanations[0].statements[0];
  const escapeHtml = (text) => text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  for (const content of [
    `<title>${escapeHtml(data.metadata.api_title)} · API Change Impact Report</title>`,
    `${data.gate} · ${data.report.risk.release_score}/100`,
    escapeHtml(change.endpoint),
    "Downstream impact: +5 per additional potential downstream consumer (cap 15).",
    "Potentially breaking",
    escapeHtml(impact.consumer_name),
    escapeHtml(statement.text),
    escapeHtml(statement.evidence_id),
  ]) {
    assert.ok(html.includes(content), `HTML export is missing: ${content}`);
  }
  if (/[<&>"]/.test(impact.consumer_name)) {
    assert.ok(!html.includes(impact.consumer_name));
  }
});
