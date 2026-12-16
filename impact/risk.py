from .models import AnalysisInput, Classification, ImpactStatus, Record

BASE_POINTS = {
    Classification.NON_BREAKING: 0,
    Classification.POTENTIAL: 30,
    Classification.BREAKING: 60,
}
DIRECT_POINTS, DIRECT_CAP = 25, 40
DOWNSTREAM_POINTS, DOWNSTREAM_CAP = 5, 15
SCORE_CAP = 100
SCOPE = "Assessment covers registered consumers only."


class ChangeScore(Record):
    change_id: str
    rule_id: str
    classification: Classification
    base_points: int
    confirmed_direct_ids: tuple[str, ...]
    additional_downstream_ids: tuple[str, ...]
    direct_points: int
    downstream_points: int
    uncapped_score: int
    score: int


class ScoringWeights(Record):
    non_breaking: int = BASE_POINTS[Classification.NON_BREAKING]
    potentially_breaking: int = BASE_POINTS[Classification.POTENTIAL]
    breaking: int = BASE_POINTS[Classification.BREAKING]
    confirmed_direct_each: int = DIRECT_POINTS
    confirmed_direct_cap: int = DIRECT_CAP
    potential_downstream_each: int = DOWNSTREAM_POINTS
    potential_downstream_cap: int = DOWNSTREAM_CAP
    change_cap: int = SCORE_CAP


class ReleaseScore(Record):
    model_version: str = "prototype-v1"
    scope: str = SCOPE
    aggregation: str = "maximum change score, or zero for an empty release"
    weights: ScoringWeights = ScoringWeights()
    release_score: int
    changes: tuple[ChangeScore, ...]


def score_release(analysis: AnalysisInput) -> ReleaseScore:
    scores = []
    for change in analysis.changes:
        direct = {
            impact.consumer_id for impact in change.impacts
            if impact.status == ImpactStatus.CONFIRMED_DIRECT
        }
        downstream = {
            impact.consumer_id for impact in change.impacts
            if impact.status == ImpactStatus.POTENTIAL_DOWNSTREAM
        } - direct
        base = BASE_POINTS[change.classification]
        direct_points = min(len(direct) * DIRECT_POINTS, DIRECT_CAP)
        downstream_points = min(len(downstream) * DOWNSTREAM_POINTS, DOWNSTREAM_CAP)
        total = base + direct_points + downstream_points
        scores.append(ChangeScore(
            change_id=change.change_id, rule_id=change.rule_id,
            classification=change.classification, base_points=base,
            confirmed_direct_ids=tuple(sorted(direct)),
            additional_downstream_ids=tuple(sorted(downstream)),
            direct_points=direct_points, downstream_points=downstream_points,
            uncapped_score=total, score=min(total, SCORE_CAP),
        ))
    return ReleaseScore(
        changes=tuple(scores), release_score=max((item.score for item in scores), default=0)
    )
