"""Rebuild a reviewed 2D song from cached detections without a GPU or a new download."""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from export_web import build_compact
from ikizulive_pipeline.formation_build import build_formation
from ikizulive_pipeline.paths import REPO_ROOT, VideoPaths


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video_id")
    args = parser.parse_args()
    paths = VideoPaths(args.video_id)
    if not paths.review.exists():
        parser.error("No reviewed track intervals for this video")
    metadata = next((p for p in (paths.meta, paths.file("meta.json")) if p.exists()), None)
    if metadata:
        meta = json.loads(metadata.read_text(encoding="utf8"))
    else:
        songs = json.loads((REPO_ROOT / "web/public/songs/index.json").read_text(encoding="utf8"))
        meta = next(s for s in songs if s["id"] == paths.video_id)
    report = build_formation(paths, meta["title"], False, paths.file("roster.json"), export_2d=True)
    paths.build_report.write_text(json.dumps(report, indent=2, default=str))
    if report["invariant_failures"]:
        raise ValueError(report["invariant_failures"])
    source = paths.formation_raw.read_bytes()
    compact = build_compact(json.loads(source))
    review = json.loads(paths.review.read_text())
    if review.get("closeups"):
        compact["video"]["closeups"] = review["closeups"]
    target = REPO_ROOT / "web" / "public" / "songs" / f"{paths.video_id}.json"
    target.write_text(json.dumps(compact, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    paths.formation.write_bytes(source)
    print(target, compact["frame_count"], "frames")


if __name__ == "__main__":
    main()
