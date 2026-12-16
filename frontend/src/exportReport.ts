import type { SpecAnalysisReport } from "./types";

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportAsJson(data: SpecAnalysisReport): string {
  const slug = data.metadata.api_title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filename = `${slug}-impact-report.json`;
  downloadBlob(
    filename,
    JSON.stringify(data, null, 2),
    "application/json"
  );
  return filename;
}

function formatClassificationLabel(classification: string): string {
  switch (classification) {
    case "non_breaking":
      return "Non-breaking";
    case "potentially_breaking":
      return "Potentially breaking";
    case "breaking":
      return "Breaking";
    default:
      return classification;
  }
}

export function exportAsMarkdown(data: SpecAnalysisReport): string {
  const { report, gate, metadata } = data;
  const lines: string[] = [
    `# API Change Impact Report — ${metadata.api_title}`,
    "",
    `- **Versions:** \`${metadata.baseline_version}\` → \`${metadata.proposed_version}\``,
    `- **Release Risk Score:** **${report.risk.release_score}/100**`,
    `- **Release Gate:** \`${gate}\``,
    `- **Endpoints Scanned:** ${metadata.endpoints_scanned}`,
    `- **Total Changes:** ${metadata.total_changes} (${metadata.counts.breaking} Breaking, ${metadata.counts.potentially_breaking} Potentially breaking, ${metadata.counts.non_breaking} Non-breaking)`,
    `- **Scoring Rule:** Base (0 Non-breaking, 30 Potentially breaking, 60 Breaking) · Direct +25 per confirmed direct impact (cap 40) · Downstream impact: +5 per additional potential downstream consumer (cap 15).`,
    ...(metadata.analyzed_at ? [`- **Analyzed At:** ${metadata.analyzed_at}`] : []),
    ...(typeof metadata.duration_ms === "number"
      ? [`- **Processing Time:** ${metadata.duration_ms.toFixed(2)} ms`]
      : []),
    "",
    "## Detected Changes & Consumer Blast Radius",
    "",
  ];

  report.input.changes.forEach((change, idx) => {
    const score = report.risk.changes[idx];
    const exp = report.explanations[idx];
    lines.push(
      `### ${idx + 1}. \`${change.endpoint}\`${change.field ? ` (\`${change.field}\`)` : ""} — Score: ${score?.score ?? 0}/100`,
      `- **Rule:** \`${change.rule_id}\` | **Classification:** ${formatClassificationLabel(change.classification)}`,
      `- **Breakdown:** Base +${score?.base_points ?? 0}, Direct +${score?.direct_points ?? 0}, Downstream +${score?.downstream_points ?? 0}`,
      "",
      "**Affected Consumers:**",
      ...(change.impacts.length
        ? change.impacts.map(
            (i) => `- ${i.consumer_name} (\`${i.consumer_id}\`): **${i.status}**`
          )
        : ["- None registered for this endpoint"]),
      "",
      "**Evidence Statements:**",
      ...(exp?.statements.map((s) => `- ${s.text} (\`${s.evidence_id}\`)`) ?? []),
      ""
    );
  });

  const slug = metadata.api_title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filename = `${slug}-impact-report.md`;
  downloadBlob(filename, lines.join("\n"), "text/markdown");
  return filename;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportAsHtml(data: SpecAnalysisReport): string {
  const { report, gate, metadata } = data;
  const cards = report.input.changes
    .map((change, idx) => {
      const score = report.risk.changes[idx];
      const exp = report.explanations[idx];
      const impactsHtml = change.impacts
        .map(
          (i) =>
            `<li><strong>${escapeHtml(i.consumer_name)}</strong> (<code>${escapeHtml(i.consumer_id)}</code>): ${escapeHtml(i.status)}</li>`
        )
        .join("");
      const statementsHtml = (exp?.statements ?? [])
        .map(
          (s) =>
            `<li>${escapeHtml(s.text)} <code class="ev">${escapeHtml(s.evidence_id)}</code></li>`
        )
        .join("");
      return `<section class="card">
        <div class="row">
          <h2>${escapeHtml(change.endpoint)}${change.field ? ` · <code>${escapeHtml(change.field)}</code>` : ""}</h2>
          <span class="score">${score?.score ?? 0}/100</span>
        </div>
        <p class="meta">${escapeHtml(formatClassificationLabel(change.classification))} · ${escapeHtml(change.rule_id)} · Base +${score?.base_points ?? 0} / Direct +${score?.direct_points ?? 0} / Downstream +${score?.downstream_points ?? 0}</p>
        <h3>Affected Consumers</h3>
        <ul>${impactsHtml || "<li>No registered consumers affected</li>"}</ul>
        <h3>Evidence &amp; Mitigations</h3>
        <ul>${statementsHtml}</ul>
      </section>`;
    })
    .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(metadata.api_title)} · API Change Impact Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 2rem 1rem; line-height: 1.55; }
  main { max-width: 960px; margin: auto; }
  .header, .card { background: #111827; border: 1px solid #334155; border-radius: 14px; padding: 1.25rem 1.5rem; margin-bottom: 1rem; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .score { font-size: 1.5rem; font-weight: 700; color: #38bdf8; }
  .gate { display: inline-block; padding: 0.25rem 0.75rem; border-radius: 999px; background: #1e293b; border: 1px solid #475569; font-family: monospace; font-size: 0.85rem; }
  .meta { color: #94a3b8; font-family: monospace; font-size: 0.85rem; }
  code { background: #0f172a; padding: 0.1rem 0.35rem; border-radius: 4px; color: #7dd3fc; font-size: 0.85em; }
  .ev { color: #94a3b8; }
  h1 { margin: 0.25rem 0; }
  h2 { margin: 0; font-size: 1.15rem; }
  h3 { margin: 0.9rem 0 0.35rem; font-size: 0.95rem; color: #cbd5e1; }
  ul { margin: 0.25rem 0; padding-left: 1.25rem; }
</style>
</head>
<body>
<main>
  <section class="header">
    <span class="gate">${escapeHtml(gate)} · ${report.risk.release_score}/100</span>
    <h1>${escapeHtml(metadata.api_title)} (${escapeHtml(metadata.baseline_version)} → ${escapeHtml(metadata.proposed_version)})</h1>
    <p class="meta">Endpoints scanned: ${metadata.endpoints_scanned} · Total changes: ${metadata.total_changes}${metadata.analyzed_at ? ` · Analyzed: ${escapeHtml(metadata.analyzed_at)}` : ""}${typeof metadata.duration_ms === "number" ? ` · Processing time: ${metadata.duration_ms.toFixed(2)} ms` : ""}</p>
    <p class="meta">Scoring rule: Base (0 Non-breaking, 30 Potentially breaking, 60 Breaking) · Direct +25 per confirmed direct impact (cap 40) · Downstream impact: +5 per additional potential downstream consumer (cap 15).</p>
  </section>
  ${cards || '<section class="card"><p>No contract changes detected.</p></section>'}
</main>
</body>
</html>`;
  const slug = metadata.api_title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filename = `${slug}-impact-report.html`;
  downloadBlob(filename, html, "text/html");
  return filename;
}
