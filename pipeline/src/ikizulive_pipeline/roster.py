from __future__ import annotations

import json
from pathlib import Path

from .paths import REPO_ROOT, ROSTER_PATH

CATALOG_PATH = REPO_ROOT / "shared" / "roster" / "catalog.json"


def resolve_roster(roster_id: str | None) -> list[dict]:
    """Resolve a roster ID (lineup, unit, group, or file path) to a Member list."""
    if not roster_id or roster_id == "ikizulive":
        return json.loads(ROSTER_PATH.read_text(encoding="utf-8"))

    candidate = Path(roster_id)
    if candidate.is_file():
        return json.loads(candidate.read_text(encoding="utf-8"))

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    for group in catalog.get("groups", []):
        by_id = {m["id"]: m for m in group.get("members", [])}
        if group.get("id") == roster_id:
            return list(group.get("members", []))
        for collection in (group.get("lineups", []), group.get("units", [])):
            for entry in collection:
                if entry.get("id") == roster_id:
                    return [
                        {**by_id[mid], "number": idx}
                        for idx, mid in enumerate(entry.get("member_ids", []), start=1)
                        if mid in by_id
                    ]

    raise ValueError(f"Unknown roster '{roster_id}'. Check shared/roster/catalog.json.")


def write_resolved_roster(roster_id: str | None, out_path: Path) -> Path:
    members = resolve_roster(roster_id)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(members, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path
