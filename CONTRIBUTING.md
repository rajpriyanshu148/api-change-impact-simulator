
# Contributing to API Change Impact Simulator

Thank you for contributing to the API Change Impact Simulator!

This project is an AI-assisted API change analysis platform that detects breaking changes, maps downstream consumer dependencies, calculates release risk scores, and provides explainable insights.

## Contribution Workflow

1. Clone the repository.
2. Create a dedicated feature branch.
3. Implement your changes following the existing architecture.
4. Run relevant tests.
5. Commit using a meaningful commit message.
6. Push your branch to GitHub.
7. Open a Pull Request for review.

## Development Guidelines

- Follow the existing project structure and coding conventions.
- Write clean, modular and maintainable code.
- Validate inputs and handle errors appropriately.
- Add tests for new functionality.
- Update technical documentation when necessary.
- Never commit API keys, passwords or sensitive credentials.

## Pull Request Guidelines

- Use a descriptive Pull Request title.
- Explain the functionality or improvements introduced.
- Include relevant test results.
- Mention affected modules and dependencies.
- Ensure existing functionality is not unintentionally broken.

---

# Project Contributors

We acknowledge the contributions of the developers who have helped design, implement and improve the API Change Impact Simulator.

## Palkin Ahuja

**GitHub:** [@palkinahuja2-projects](https://github.com/palkinahuja2-projects)

**Role:** Backend Engineer – Risk Engine, AI Explanation & Evaluation

### Major Contributions

#### 1. Risk Engine
- Developed the deterministic API change risk-scoring engine.
- Implemented classification-based base risk scoring.
- Added direct consumer impact, downstream impact, consumer criticality and evidence uncertainty calculations.
- Implemented configurable scoring weights and model versioning.
- Added per-change score breakdowns and release-level risk aggregation.
- Implemented consumer deduplication and impact precedence rules.
- Added input validation and scoring constraints.

#### 2. AI Explanation Adapter
- Developed the evidence-based explanation layer.
- Integrated optional OpenAI-powered evidence statement ordering.
- Implemented strict validation of AI-generated evidence ordering.
- Preserved server-generated evidence wording and deterministic scoring.
- Added deterministic fallback handling for missing configuration, timeouts, malformed responses and invalid AI output.

#### 3. Evaluation & Testing
- Developed the evaluation module for risk-engine verification.
- Created a labelled classification contract dataset containing 12 synthetic cases.
- Implemented API regression and evaluation scenarios.
- Added tests covering risk scoring, API behaviour, evaluation and mocked AI adapter responses.
- Developed evaluation and demo output generation.

#### 4. API Integration & Demonstrations
- Developed the standalone FastAPI risk-engine application.
- Implemented risk analysis and what-if simulation endpoints.
- Added demonstration scenarios for response-field removal, additive changes, downstream impact and operation removal.
- Integrated the risk engine into the unified API analysis pipeline.

### Key Files Developed

| File / Directory | Contribution |
|---|---|
| `impact/models.py` | Validated data and scoring models |
| `impact/risk.py` | Deterministic risk engine |
| `impact/explanation.py` | AI explanation adapter |
| `impact/api.py` | Risk-engine FastAPI endpoints |
| `impact/demo.py` | Demo scenarios and fixtures |
| `impact/evaluate.py` | Evaluation framework |
| `impact/output.py` | Evaluation and demo output generation |
| `tests/palkin/` | Risk engine, API, evaluation and AI adapter tests |
| `classification_contract_dataset.json` | Labelled classification fixtures |
| `docs/Palkin_Risk_Engine_README.md` | Risk-engine usage documentation |
| `docs/Palkin_Technical_Documentation.md` | Technical design documentation |

### Engineering Impact

Palkin's work provides the deterministic risk assessment and evidence-based explanation layer of the platform.

Her implementation enables the system to transform upstream semantic API change findings and consumer dependency evidence into versioned risk scores, detailed scoring breakdowns, release assessments and what-if comparisons.

The AI integration remains optional, with deterministic fallback behaviour ensuring that core risk scoring does not depend on an external language model.

---

## Acknowledgements

We appreciate the engineering contributions, collaboration and effort of everyone helping develop this project.

Every contribution helps make the API Change Impact Simulator more reliable, explainable and useful for real-world API release safety.
