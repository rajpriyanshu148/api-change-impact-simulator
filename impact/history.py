"""Persistent release analysis history store."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from .registry import _storage_path

_REQUIRED_ENTRY_KEYS = {
    "id",
    "created_at",
    "api_title",
    "baseline_version",
    "proposed_version",
    "release_score",
    "gate",
    "total_changes",
    "baseline_spec",
    "proposed_spec",
}


class HistoryStore:
    """Stores recent OpenAPI release impact analyses (max 25 entries)."""

    def __init__(self, path: Path | None = None):
        self._path = path

    @property
    def path(self) -> Path:
        if self._path is None:
            self._path = _storage_path("history.json")
        return self._path

    def list_entries(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError(f"Stored history file '{self.path.name}' is malformed JSON.") from exc
        if not isinstance(raw, list):
            raise ValueError(f"Stored history file '{self.path.name}' must contain a JSON array.")
        validated: list[dict] = []
        for idx, item in enumerate(raw):
            if not isinstance(item, dict) or not _REQUIRED_ENTRY_KEYS.issubset(item.keys()):
                raise ValueError(
                    f"Stored history entry at index {idx} in '{self.path.name}' is missing required fields."
                )
            validated.append(item)
        return validated

    def get_entry(self, entry_id: str) -> dict:
        clean_id = entry_id.strip()
        if not clean_id:
            raise KeyError("History record ID cannot be empty.")
        for entry in self.list_entries():
            if entry.get("id") == clean_id:
                return entry
        raise KeyError(f"History record '{entry_id}' was not found.")

    def record_analysis(
        self,
        *,
        api_title: str,
        baseline_version: str,
        proposed_version: str,
        release_score: int,
        gate: str,
        total_changes: int,
        baseline_spec: str,
        proposed_spec: str,
        snapshot: dict | None = None,
    ) -> dict:
        entries = self.list_entries()
        entry: dict = {
            "id": uuid4().hex[:10],
            "created_at": datetime.now(timezone.utc).isoformat(),
            "api_title": api_title,
            "baseline_version": baseline_version,
            "proposed_version": proposed_version,
            "release_score": release_score,
            "gate": gate,
            "total_changes": total_changes,
            "baseline_spec": baseline_spec,
            "proposed_spec": proposed_spec,
        }
        if snapshot is not None:
            entry["snapshot"] = snapshot
        updated = [entry, *entries][:25]
        self.path.write_text(json.dumps(updated, indent=2) + "\n", encoding="utf-8")
        return entry

    def delete_entry(self, entry_id: str) -> list[dict]:
        entries = self.list_entries()
        remaining = [e for e in entries if e.get("id") != entry_id]
        if len(remaining) == len(entries):
            raise KeyError(f"History record '{entry_id}' was not found.")
        self.path.write_text(json.dumps(remaining, indent=2) + "\n", encoding="utf-8")
        return remaining

    def clear(self) -> list[dict]:
        self.path.write_text("[]\n", encoding="utf-8")
        return []


history_store = HistoryStore()
