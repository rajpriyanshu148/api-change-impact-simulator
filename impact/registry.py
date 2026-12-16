"""Consumer Registry and multi-hop dependency graph traversal."""

from __future__ import annotations

import json
import os
from collections import deque
from pathlib import Path
from typing import Literal

from .models import ConsumerImpact, ImpactStatus, Label, Record


class ConsumerSubscription(Record):
    endpoint: Label
    required_fields: tuple[Label, ...] = ()


class RegisteredConsumer(Record):
    consumer_id: Label
    consumer_name: Label
    tier: Literal["critical", "standard", "internal"] = "standard"
    owner: Label = "Platform Team"
    subscriptions: tuple[ConsumerSubscription, ...] = ()
    depends_on: tuple[Label, ...] = ()


DEFAULT_CONSUMERS: tuple[RegisteredConsumer, ...] = (
    RegisteredConsumer(
        consumer_id="mobile",
        consumer_name="Mobile App (iOS / Android)",
        tier="critical",
        owner="Mobile Core",
        subscriptions=(
            ConsumerSubscription(
                endpoint="GET /users/{id}",
                required_fields=("id", "name", "email"),
            ),
            ConsumerSubscription(
                endpoint="POST /checkout",
                required_fields=("payment_intent_id", "amount", "status"),
            ),
            ConsumerSubscription(
                endpoint="DELETE /orders/{id}",
                required_fields=("cancelled",),
            ),
        ),
    ),
    RegisteredConsumer(
        consumer_id="web",
        consumer_name="Web Customer Portal",
        tier="critical",
        owner="Frontend Platform",
        subscriptions=(
            ConsumerSubscription(
                endpoint="GET /users/{id}",
                required_fields=("id", "name"),
            ),
            ConsumerSubscription(
                endpoint="POST /checkout",
                required_fields=("payment_intent_id", "status"),
            ),
            ConsumerSubscription(
                endpoint="GET /orders/{id}",
                required_fields=("order_id", "status"),
            ),
        ),
    ),
    RegisteredConsumer(
        consumer_id="partner-webhook",
        consumer_name="Partner Webhook Dispatcher",
        tier="standard",
        owner="Integrations",
        subscriptions=(
            ConsumerSubscription(
                endpoint="POST /checkout",
                required_fields=("receipt_url", "amount"),
            ),
            ConsumerSubscription(
                endpoint="GET /orders/{id}",
                required_fields=("order_id", "tracking_code"),
            ),
        ),
    ),
    RegisteredConsumer(
        consumer_id="reporting",
        consumer_name="Analytics & Reporting Warehouse",
        tier="standard",
        owner="Data Engineering",
        depends_on=("mobile", "partner-webhook"),
    ),
    RegisteredConsumer(
        consumer_id="billing-sync",
        consumer_name="Billing Reconciliation Worker",
        tier="critical",
        owner="FinOps",
        depends_on=("reporting", "web"),
    ),
)


def _storage_path(filename: str) -> Path:
    local_dir = Path(__file__).resolve().parent.parent / "data"
    try:
        local_dir.mkdir(parents=True, exist_ok=True)
        probe = local_dir / ".write_test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return local_dir / filename
    except OSError:
        tmp_dir = Path(os.getenv("TMPDIR", "/tmp")) / "api_impact_data"
        tmp_dir.mkdir(parents=True, exist_ok=True)
        return tmp_dir / filename


class ConsumerRegistryStore:
    """JSON-backed CRUD store for registered API consumers."""

    def __init__(self, path: Path | None = None):
        self._path = path

    @property
    def path(self) -> Path:
        if self._path is None:
            self._path = _storage_path("consumers.json")
        return self._path

    def list_consumers(self) -> list[RegisteredConsumer]:
        if not self.path.exists():
            self.save_consumers(list(DEFAULT_CONSUMERS))
            return list(DEFAULT_CONSUMERS)
        raw = json.loads(self.path.read_text(encoding="utf-8"))
        return [RegisteredConsumer.model_validate(item) for item in raw]

    def save_consumers(self, consumers: list[RegisteredConsumer]) -> list[RegisteredConsumer]:
        ids = set()
        for c in consumers:
            if c.consumer_id in ids:
                raise ValueError(f"Duplicate consumer_id: {c.consumer_id}")
            if c.consumer_id in c.depends_on:
                raise ValueError(f"Consumer '{c.consumer_id}' cannot depend on itself.")
            ids.add(c.consumer_id)
        payload = [c.model_dump() for c in consumers]
        self.path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        return consumers

    def _validate_consumer_deps(
        self, consumer: RegisteredConsumer, known_ids: set[str]
    ) -> RegisteredConsumer:
        cleaned_deps = tuple(dict.fromkeys(consumer.depends_on))
        if consumer.consumer_id in cleaned_deps:
            raise ValueError(
                f"Consumer '{consumer.consumer_id}' cannot depend on itself."
            )
        unknown = [dep for dep in cleaned_deps if dep not in known_ids]
        if unknown:
            raise ValueError(
                f"Unknown upstream dependency ID(s): {', '.join(unknown)}"
            )
        return RegisteredConsumer(
            consumer_id=consumer.consumer_id,
            consumer_name=consumer.consumer_name,
            tier=consumer.tier,
            owner=consumer.owner,
            subscriptions=consumer.subscriptions,
            depends_on=cleaned_deps,
        )

    def create_consumer(self, consumer: RegisteredConsumer) -> list[RegisteredConsumer]:
        consumers = self.list_consumers()
        existing_ids = {c.consumer_id for c in consumers}
        if consumer.consumer_id in existing_ids:
            raise ValueError(f"Duplicate consumer_id: {consumer.consumer_id}")
        validated = self._validate_consumer_deps(consumer, existing_ids)
        return self.save_consumers([*consumers, validated])

    def update_consumer(
        self, consumer_id: str, consumer: RegisteredConsumer
    ) -> list[RegisteredConsumer]:
        consumers = self.list_consumers()
        existing_ids = {c.consumer_id for c in consumers}
        if consumer_id not in existing_ids:
            raise KeyError(f"Consumer '{consumer_id}' not found.")
        if consumer.consumer_id != consumer_id:
            raise ValueError(
                f"Consumer ID '{consumer.consumer_id}' does not match target '{consumer_id}'."
            )
        validated = self._validate_consumer_deps(consumer, existing_ids)
        updated = [validated if c.consumer_id == consumer_id else c for c in consumers]
        return self.save_consumers(updated)

    def upsert_consumer(self, consumer: RegisteredConsumer) -> list[RegisteredConsumer]:
        consumers = self.list_consumers()
        existing_ids = {c.consumer_id for c in consumers}
        validated = self._validate_consumer_deps(consumer, existing_ids)
        if consumer.consumer_id in existing_ids:
            updated = [
                validated if c.consumer_id == consumer.consumer_id else c
                for c in consumers
            ]
        else:
            updated = [*consumers, validated]
        return self.save_consumers(updated)

    def delete_consumer(self, consumer_id: str) -> list[RegisteredConsumer]:
        consumers = self.list_consumers()
        remaining = []
        for c in consumers:
            if c.consumer_id == consumer_id:
                continue
            cleaned_deps = tuple(d for d in c.depends_on if d != consumer_id)
            remaining.append(
                RegisteredConsumer(
                    consumer_id=c.consumer_id,
                    consumer_name=c.consumer_name,
                    tier=c.tier,
                    owner=c.owner,
                    subscriptions=c.subscriptions,
                    depends_on=cleaned_deps,
                )
            )
        return self.save_consumers(remaining)

    def reset(self) -> list[RegisteredConsumer]:
        return self.save_consumers(list(DEFAULT_CONSUMERS))


registry_store = ConsumerRegistryStore()


def _matches_endpoint(sub_endpoint: str, target_endpoint: str) -> bool:
    return sub_endpoint.strip().upper() in ("*", target_endpoint.strip().upper())


def resolve_consumer_impacts(
    endpoint: str,
    kind: str,
    field: str | None,
    consumers: list[RegisteredConsumer],
) -> tuple[ConsumerImpact, ...]:
    """Compute direct and multi-hop downstream consumer impacts for a single API change."""
    direct_statuses: dict[str, ImpactStatus] = {}
    by_id = {c.consumer_id: c for c in consumers}

    non_breaking_kinds = {
        "operation_added",
        "response_property_added",
        "optional_request_added",
    }
    always_breaking_for_subscribers = {
        "operation_removed",
        "response_status_removed",
        "required_request_added",
        "request_became_required",
        "request_type_changed",
    }

    for consumer in consumers:
        matched_subs = [
            s for s in consumer.subscriptions if _matches_endpoint(s.endpoint, endpoint)
        ]
        if not matched_subs:
            continue

        if kind in non_breaking_kinds:
            direct_statuses[consumer.consumer_id] = ImpactStatus.NO_CONFIRMED_IMPACT
            continue

        if kind in always_breaking_for_subscribers:
            direct_statuses[consumer.consumer_id] = ImpactStatus.CONFIRMED_DIRECT
            continue

        # Field-level check (e.g. response_property_removed, response_type_changed, request_property_removed)
        req_fields = {f for s in matched_subs for f in s.required_fields}
        if field and field in req_fields:
            direct_statuses[consumer.consumer_id] = ImpactStatus.CONFIRMED_DIRECT
        elif not req_fields and kind == "response_type_changed":
            direct_statuses[consumer.consumer_id] = ImpactStatus.CONFIRMED_DIRECT
        elif not req_fields:
            direct_statuses[consumer.consumer_id] = ImpactStatus.POTENTIAL_DIRECT
        else:
            direct_statuses[consumer.consumer_id] = ImpactStatus.NO_CONFIRMED_IMPACT

    # Build reverse adjacency map: upstream_id -> downstream consumer IDs
    reverse_graph: dict[str, list[str]] = {}
    for consumer in consumers:
        for upstream_id in consumer.depends_on:
            if upstream_id in by_id:
                reverse_graph.setdefault(upstream_id, []).append(consumer.consumer_id)

    # BFS from confirmed direct consumers to mark multi-hop downstream impact
    queue: deque[str] = deque(
        cid for cid, st in direct_statuses.items() if st == ImpactStatus.CONFIRMED_DIRECT
    )
    downstream_visited: set[str] = set()
    while queue:
        current = queue.popleft()
        for child_id in reverse_graph.get(current, []):
            if child_id in downstream_visited:
                continue
            downstream_visited.add(child_id)
            queue.append(child_id)

    impacts: list[ConsumerImpact] = []
    for consumer in consumers:
        cid = consumer.consumer_id
        if cid in direct_statuses:
            status = direct_statuses[cid]
        elif cid in downstream_visited:
            status = ImpactStatus.POTENTIAL_DOWNSTREAM
        else:
            # Skip uninvolved unrelated consumers if they have no subscription and no downstream link
            continue
        impacts.append(
            ConsumerImpact(
                consumer_id=cid,
                consumer_name=consumer.consumer_name,
                status=status,
            )
        )

    return tuple(impacts)
