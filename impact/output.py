"""Export reproducible demo and evaluation output as JSON and an offline HTML report."""

import json
from html import escape
from pathlib import Path

from fastapi.testclient import TestClient

from .api import app
from .evaluate import run_evaluation


DEMO_CASES = {
    "remove-email": "Remove email",
    "add-nickname": "Add optional nickname",
    "downstream": "Remove email with a downstream dependency",
    "remove-operation": "Remove the API operation",
}


def collect():
    with TestClient(app) as client:
        def get(path):
            response = client.get(path)
            response.raise_for_status()
            return response.json()

        demos = {name: get(f"/demo/{name}") for name in DEMO_CASES}
        what_if = get("/demo-what-if")
    return {"demos": demos, "what_if": what_if, "evaluation": run_evaluation()}


def html_report(output):
    evaluation = output["evaluation"]
    classification = evaluation["classification"]
    cards = []
    for name, report in output["demos"].items():
        risk = report["risk"]
        change = risk["changes"][0]
        statements = "".join(
            f'<li>{escape(item["text"])}<br><code>{escape(item["evidence_id"])}</code></li>'
            for item in report["explanations"][0]["statements"]
        )
        cards.append(f'<section><h2>{escape(DEMO_CASES[name])}</h2>'
                     f'<p class="score">{risk["release_score"]}<small>/100</small></p>'
                     f'<p>{escape(change["classification"].replace("_", " ").capitalize())}'
                     f' · {escape(change["rule_id"])}</p>'
                     f'<details><summary>Explanation and evidence</summary><ul>{statements}</ul>'
                     '</details></section>')
    comparison = output["what_if"]
    before = comparison["baseline"]["risk"]["release_score"]
    after = comparison["scenario"]["risk"]["release_score"]
    checks = "".join(
        f'<tr><td>{escape(item["case_id"])}</td>'
        f'<td>{"Pass" if item["passed"] else "Fail"}</td></tr>'
        for item in evaluation["cases"]
    )
    return f"""<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API Change Impact Simulator · Demo output</title>
<style>
body{{margin:0;background:#101419;color:#eef3f7;font:1rem/1.55 system-ui}}
main{{max-width:960px;margin:auto;padding:2rem 1rem}}
h1{{font-size:clamp(2rem,6vw,3.5rem);line-height:1.05;letter-spacing:-.045em;margin:.3em 0}}
h2{{font-size:1.2rem;margin:0}}
p{{margin:.45em 0;color:#c5d1db}}
.eyebrow,code{{color:#a9c7ff;font-family:monospace;overflow-wrap:anywhere}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px}}
section{{border:1px solid #36424e;background:#191f27;border-radius:12px;padding:16px}}
main>section,.grid{{margin-top:14px}}
.score{{font-size:2rem;font-weight:700;color:#88f4c5}}
small{{font-size:1rem}}
summary{{cursor:pointer;margin-top:9px}}
li{{margin:8px 0}}
table{{border-collapse:collapse;width:100%;margin-top:8px;text-align:left}}
th,td{{padding:5px 0;border-bottom:1px solid #36424e}}
</style>
<main>
<div class="eyebrow">CAP679 · API CHANGE IMPACT SIMULATOR</div>
<h1>Module output</h1>
<p>FastAPI demo results for registered consumers. Explanations shown here use the local template.</p>
<div class="grid">{''.join(cards)}</div>
<section><h2>What-if simulation</h2>
<p>Restoring email in a temporary copy reduced risk from {before} to {after}.
The original specification was preserved in the evaluation.</p></section>
<section><h2>Evaluation</h2>
<p><strong>{evaluation["passed"]} of {evaluation["total"]} checks passed.</strong>
Classification matched {classification["accuracy"]:.0%} of the {classification["total_cases"]}
synthetic labeled OpenAPI cases. These authored fixtures measure rule conformance, not generalization to production APIs. AI responses were simulated in the tests.</p>
<details><summary>Test results</summary><table>
<thead><tr><th scope="col">Test case</th><th scope="col">Result</th></tr></thead>
<tbody>{checks}</tbody></table></details></section>
</main>
</html>
"""


if __name__ == "__main__":
    output = collect()
    Path("demo_output.json").write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    Path("evaluation_results.json").write_text(
        json.dumps(output["evaluation"], indent=2) + "\n", encoding="utf-8"
    )
    Path("API_Impact_Output.html").write_text(html_report(output), encoding="utf-8")
    evaluation = output["evaluation"]
    print(f'{evaluation["passed"]} of {evaluation["total"]} checks passed.')
    raise SystemExit(evaluation["passed"] != evaluation["total"])
