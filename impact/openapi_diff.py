"""Full OpenAPI 3.0/3.1 specification parser, $ref resolver, and semantic diff classifier."""

from __future__ import annotations

import json
import re
from typing import Any

import yaml

from .models import AnalysisInput, Change, Classification
from .registry import RegisteredConsumer, resolve_consumer_impacts

HTTP_METHODS = ("get", "post", "put", "patch", "delete")
MAX_SPEC_BYTES = 2 * 1024 * 1024  # 2 MiB max per specification document
_OPENAPI_VERSION_RE = re.compile(r"^3\.[01](\.[0-9]+)?([+-].*)?$")


def parse_openapi_spec(raw: str | dict[str, Any]) -> dict[str, Any]:
    """Parse an OpenAPI JSON or YAML document and validate top-level structure."""
    if isinstance(raw, dict):
        doc = raw
    elif isinstance(raw, str):
        if len(raw.encode("utf-8")) > MAX_SPEC_BYTES:
            raise ValueError(
                "Specification exceeds the maximum allowed size of 2 MB."
            )
        text = raw.strip()
        if not text:
            raise ValueError("Specification text cannot be empty.")
        looks_like_json = text.startswith("{") or text.startswith("[")
        try:
            doc = json.loads(text)
        except json.JSONDecodeError as json_exc:
            if looks_like_json:
                raise ValueError(
                    f"Invalid JSON specification: {json_exc.msg} (line {json_exc.lineno}, column {json_exc.colno})."
                ) from json_exc
            try:
                doc = yaml.safe_load(text)
            except yaml.YAMLError as yaml_exc:
                raise ValueError(f"Invalid YAML specification: {yaml_exc}") from yaml_exc
    else:
        raise ValueError("OpenAPI specification must be a JSON/YAML string or object.")

    if not isinstance(doc, dict):
        raise ValueError("Unsupported OpenAPI input: specification must parse to a JSON or YAML object.")
    if "swagger" in doc and "openapi" not in doc:
        raise ValueError(
            f"Unsupported OpenAPI version (Swagger {doc.get('swagger')}): only OpenAPI 3.0.x and 3.1.x are supported."
        )
    version = doc.get("openapi")
    if not isinstance(version, str) or not version.strip():
        raise ValueError(
            "Malformed OpenAPI input: specification must include an 'openapi' version field (3.0.x or 3.1.x)."
        )
    if not _OPENAPI_VERSION_RE.match(version.strip()):
        raise ValueError(
            f"Unsupported OpenAPI version '{version}': only OpenAPI 3.0.x and 3.1.x are supported."
        )
    if "info" in doc and doc["info"] is not None and not isinstance(doc["info"], dict):
        raise ValueError("Malformed OpenAPI input: 'info' must be an object.")
    if "components" in doc and doc["components"] is not None and not isinstance(doc["components"], dict):
        raise ValueError("Malformed OpenAPI input: 'components' must be an object.")
    if "paths" not in doc or not isinstance(doc["paths"], dict):
        raise ValueError("Malformed OpenAPI input: specification must contain a 'paths' object.")
    for path_key, path_item in doc["paths"].items():
        if not isinstance(path_key, str) or not path_key.startswith("/"):
            raise ValueError(
                f"Malformed OpenAPI path '{path_key}': path keys must start with '/'."
            )
        if path_item is not None and not isinstance(path_item, dict):
            raise ValueError(
                f"Invalid OpenAPI path item at '{path_key}': expected an object."
            )
        if isinstance(path_item, dict):
            for method in HTTP_METHODS:
                op = path_item.get(method)
                if op is not None and not isinstance(op, dict):
                    raise ValueError(
                        f"Invalid OpenAPI operation '{method.upper()} {path_key}': expected an object."
                    )
                if isinstance(op, dict) and "responses" in op and op["responses"] is not None and not isinstance(op["responses"], dict):
                    raise ValueError(
                        f"Invalid OpenAPI responses in '{method.upper()} {path_key}': expected an object."
                    )
    return doc


def resolve_ref(doc: dict[str, Any], node: Any, seen: set[str] | None = None) -> Any:
    """Resolve local JSON Pointer $ref references safely with cycle detection."""
    if not isinstance(node, dict) or "$ref" not in node:
        return node
    ref = node["$ref"]
    if not isinstance(ref, str) or not ref.startswith("#/"):
        return node
    seen = seen or set()
    if ref in seen:
        return {}
    seen = {*seen, ref}

    target: Any = doc
    for part in ref[2:].split("/"):
        token = part.replace("~1", "/").replace("~0", "~")
        if isinstance(target, dict) and token in target:
            target = target[token]
        else:
            return {}
    return resolve_ref(doc, target, seen)


def extract_schema_properties(
    doc: dict[str, Any], schema: Any, seen: set[str] | None = None
) -> dict[str, dict[str, Any]]:
    """Extract flattened property definitions {field: {type, required}} from an OpenAPI schema."""
    resolved = resolve_ref(doc, schema, seen)
    if not isinstance(resolved, dict):
        return {}

    props: dict[str, dict[str, Any]] = {}
    raw_required = resolved.get("required")
    if raw_required is not None and not isinstance(raw_required, list):
        raise ValueError("Malformed OpenAPI schema: 'required' must be an array of property names.")
    required_set = {item for item in (raw_required or []) if isinstance(item, str)}

    if "allOf" in resolved and isinstance(resolved["allOf"], list):
        for sub in resolved["allOf"]:
            sub_props = extract_schema_properties(doc, sub, seen)
            for name, meta in sub_props.items():
                props[name] = meta

    raw_props = resolved.get("properties")
    if isinstance(raw_props, dict):
        for name, prop_schema in raw_props.items():
            prop_resolved = resolve_ref(doc, prop_schema, seen)
            prop_type = (
                prop_resolved.get("type", "any")
                if isinstance(prop_resolved, dict)
                else "any"
            )
            if isinstance(prop_type, list):
                prop_type = "|".join(str(t) for t in prop_type)
            props[name] = {
                "type": str(prop_type),
                "required": name in required_set,
            }

    for name in required_set:
        if name in props:
            props[name]["required"] = True

    return props


def _extract_response_map(doc: dict[str, Any], op: dict[str, Any]) -> dict[str, dict[str, dict[str, Any]]]:
    responses = op.get("responses") or {}
    out: dict[str, dict[str, dict[str, Any]]] = {}
    for code, resp_obj in responses.items():
        code_str = str(code)
        if not code_str.startswith("2"):
            continue
        resp = resolve_ref(doc, resp_obj)
        if not isinstance(resp, dict):
            continue
        content = resp.get("content") or {}
        if not isinstance(content, dict):
            raise ValueError(f"Malformed OpenAPI response '{code_str}': 'content' must be an object.")
        app_json = content.get("application/json") or next(iter(content.values()), None)
        if isinstance(app_json, dict) and "schema" in app_json:
            out[code_str] = extract_schema_properties(doc, app_json["schema"])
        else:
            out[code_str] = {}
    return out


def _extract_request_fields(doc: dict[str, Any], path_item: dict[str, Any], op: dict[str, Any]) -> dict[str, dict[str, Any]]:
    fields: dict[str, dict[str, Any]] = {}
    path_params = path_item.get("parameters")
    op_params = op.get("parameters")
    if path_params is not None and not isinstance(path_params, list):
        raise ValueError("Malformed OpenAPI path parameters: expected an array.")
    if op_params is not None and not isinstance(op_params, list):
        raise ValueError("Malformed OpenAPI operation parameters: expected an array.")
    for raw_param in [*(path_params or []), *(op_params or [])]:
        param = resolve_ref(doc, raw_param)
        if not isinstance(param, dict) or "name" not in param:
            continue
        name = str(param["name"])
        p_schema = resolve_ref(doc, param.get("schema") or {})
        p_type = p_schema.get("type", "string") if isinstance(p_schema, dict) else "string"
        fields[f"{param.get('in', 'query')}:{name}"] = {
            "label": name,
            "type": str(p_type),
            "required": bool(param.get("required", False)),
        }

    req_body = resolve_ref(doc, op.get("requestBody"))
    if isinstance(req_body, dict):
        content = req_body.get("content") or {}
        if not isinstance(content, dict):
            raise ValueError("Malformed OpenAPI requestBody: 'content' must be an object.")
        app_json = content.get("application/json") or next(iter(content.values()), None)
        if isinstance(app_json, dict) and "schema" in app_json:
            body_props = extract_schema_properties(doc, app_json["schema"])
            for name, meta in body_props.items():
                fields[f"body:{name}"] = {
                    "label": name,
                    "type": meta["type"],
                    "required": bool(meta["required"]),
                }
    return fields


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:48] or "item"


def diff_openapi_specs(
    baseline_raw: str | dict[str, Any],
    proposed_raw: str | dict[str, Any],
    consumers: list[RegisteredConsumer],
    reverted_change_ids: set[str] | None = None,
) -> tuple[AnalysisInput, dict[str, Any]]:
    """Diff two OpenAPI 3.x specs and resolve consumer blast radius per change."""
    old_doc = parse_openapi_spec(baseline_raw)
    new_doc = parse_openapi_spec(proposed_raw)
    reverted = reverted_change_ids or set()

    old_paths: dict[str, dict[str, Any]] = old_doc.get("paths") or {}
    new_paths: dict[str, dict[str, Any]] = new_doc.get("paths") or {}
    all_paths = sorted(set(old_paths.keys()) | set(new_paths.keys()))

    changes: list[Change] = []
    used_ids: set[str] = set()
    endpoints_scanned = 0

    def next_id(base: str) -> str:
        candidate = base
        idx = 2
        while candidate in used_ids:
            candidate = f"{base}-{idx}"
            idx += 1
        used_ids.add(candidate)
        return candidate

    def add_change(
        *,
        base_id: str,
        endpoint: str,
        kind: str,
        field: str | None,
        rule_id: str,
        classification: Classification,
    ) -> None:
        cid = next_id(base_id)
        if cid in reverted:
            return
        impacts = resolve_consumer_impacts(endpoint, kind, field, consumers)
        changes.append(
            Change(
                change_id=cid,
                endpoint=endpoint,
                kind=kind,
                field=field,
                rule_id=rule_id,
                classification=classification,
                impacts=impacts,
            )
        )

    for path in all_paths:
        old_path_item = old_paths.get(path) or {}
        new_path_item = new_paths.get(path) or {}
        for method in HTTP_METHODS:
            old_op = old_path_item.get(method)
            new_op = new_path_item.get(method)
            if not old_op and not new_op:
                continue
            endpoints_scanned += 1
            endpoint = f"{method.upper()} {path}"
            ep_slug = _slug(endpoint)

            old_req = _extract_request_fields(old_doc, old_path_item, old_op) if old_op else {}
            new_req = _extract_request_fields(new_doc, new_path_item, new_op) if new_op else {}
            old_resp = _extract_response_map(old_doc, old_op) if old_op else {}
            new_resp = _extract_response_map(new_doc, new_op) if new_op else {}

            if old_op and not new_op:
                add_change(
                    base_id=f"{ep_slug}-op-removed",
                    endpoint=endpoint,
                    kind="operation_removed",
                    field=None,
                    rule_id="OP-REMOVE-001",
                    classification=Classification.BREAKING,
                )
                continue

            if new_op and not old_op:
                add_change(
                    base_id=f"{ep_slug}-op-added",
                    endpoint=endpoint,
                    kind="operation_added",
                    field=None,
                    rule_id="OP-ADD-001",
                    classification=Classification.NON_BREAKING,
                )
                continue

            assert isinstance(old_op, dict) and isinstance(new_op, dict)

            # 1. Request parameters & body fields
            for key in sorted(new_req.keys() - old_req.keys()):
                meta = new_req[key]
                is_req = meta["required"]
                add_change(
                    base_id=f"{ep_slug}-req-add-{_slug(meta['label'])}",
                    endpoint=endpoint,
                    kind="required_request_added" if is_req else "optional_request_added",
                    field=meta["label"],
                    rule_id="REQ-PARAM-ADD-001" if is_req else "REQ-PARAM-ADD-002",
                    classification=Classification.BREAKING if is_req else Classification.NON_BREAKING,
                )
            for key in sorted(old_req.keys() - new_req.keys()):
                meta = old_req[key]
                add_change(
                    base_id=f"{ep_slug}-req-rem-{_slug(meta['label'])}",
                    endpoint=endpoint,
                    kind="request_property_removed",
                    field=meta["label"],
                    rule_id="REQ-PROP-REMOVE-001",
                    classification=Classification.POTENTIAL,
                )
            for key in sorted(set(old_req.keys()) & set(new_req.keys())):
                before_m, after_m = old_req[key], new_req[key]
                if not before_m["required"] and after_m["required"]:
                    add_change(
                        base_id=f"{ep_slug}-req-required-{_slug(after_m['label'])}",
                        endpoint=endpoint,
                        kind="request_became_required",
                        field=after_m["label"],
                        rule_id="REQ-PARAM-REQ-001",
                        classification=Classification.BREAKING,
                    )
                if before_m["type"] != after_m["type"]:
                    add_change(
                        base_id=f"{ep_slug}-req-type-{_slug(after_m['label'])}",
                        endpoint=endpoint,
                        kind="request_type_changed",
                        field=after_m["label"],
                        rule_id="REQ-TYPE-CHANGE-001",
                        classification=Classification.BREAKING,
                    )

            # 2. Response 2xx status codes and schema properties
            old_resps = old_resp
            new_resps = new_resp

            for code in sorted(old_resps.keys() - new_resps.keys()):
                add_change(
                    base_id=f"{ep_slug}-resp-{code}-removed",
                    endpoint=endpoint,
                    kind="response_status_removed",
                    field=f"HTTP {code}",
                    rule_id="RESP-STATUS-REMOVE-001",
                    classification=Classification.BREAKING,
                )

            for code in sorted(set(old_resps.keys()) & set(new_resps.keys())):
                before_props = old_resps[code]
                after_props = new_resps[code]

                for prop in sorted(before_props.keys() - after_props.keys()):
                    is_req = bool(before_props[prop].get("required", False))
                    add_change(
                        base_id=f"{ep_slug}-resp-rem-{_slug(prop)}",
                        endpoint=endpoint,
                        kind="response_property_removed",
                        field=prop,
                        rule_id="RESP-PROP-REMOVE-REQ-001" if is_req else "RESP-PROP-REMOVE-001",
                        classification=Classification.BREAKING if is_req else Classification.POTENTIAL,
                    )

                for prop in sorted(after_props.keys() - before_props.keys()):
                    add_change(
                        base_id=f"{ep_slug}-resp-add-{_slug(prop)}",
                        endpoint=endpoint,
                        kind="response_property_added",
                        field=prop,
                        rule_id="RESP-PROP-ADD-001",
                        classification=Classification.NON_BREAKING,
                    )

                for prop in sorted(set(before_props.keys()) & set(after_props.keys())):
                    old_t = before_props[prop]["type"]
                    new_t = after_props[prop]["type"]
                    if old_t != new_t:
                        add_change(
                            base_id=f"{ep_slug}-resp-type-{_slug(prop)}",
                            endpoint=endpoint,
                            kind="response_type_changed",
                            field=prop,
                            rule_id="RESP-TYPE-CHANGE-001",
                            classification=Classification.BREAKING,
                        )

    old_info = old_doc.get("info") or {}
    new_info = new_doc.get("info") or {}
    metadata = {
        "api_title": new_info.get("title") or old_info.get("title") or "Untitled API",
        "baseline_version": str(old_info.get("version") or "baseline"),
        "proposed_version": str(new_info.get("version") or "proposed"),
        "endpoints_scanned": endpoints_scanned,
        "total_changes": len(changes),
        "reverted_count": len(reverted),
        "counts": {
            "breaking": sum(1 for c in changes if c.classification == Classification.BREAKING),
            "potentially_breaking": sum(
                1 for c in changes if c.classification == Classification.POTENTIAL
            ),
            "non_breaking": sum(
                1 for c in changes if c.classification == Classification.NON_BREAKING
            ),
        },
    }
    return AnalysisInput(changes=tuple(changes)), metadata
