"""Apply reviewed raw detection IDs before interpolation. Intervals are inclusive."""
from itertools import combinations
from math import dist

from .gap_recovery import make_visible_obs
from .occlusion_geometry import iou


def reviewed_frames(review, members, n):
    if review["frame_count"] != n or set(review["ranges"]) != set(members):
        raise ValueError("Review does not match the video or roster")
    end = review["last_dance_frame"]
    first = review.get("first_dance_frame", 0)
    if not 0 <= first <= end < n:
        raise ValueError("Invalid last dance frame")
    frames = [{} for _ in range(n)]
    for member, spans in review["ranges"].items():
        for start, stop, raw_id in spans:
            if not first <= start <= stop <= end:
                raise ValueError(f"Invalid interval for {member}")
            for f in range(start, stop + 1):
                if raw_id in frames[f] or member in frames[f].values():
                    raise ValueError(f"Conflicting assignment at frame {f}")
                frames[f][raw_id] = member
    return frames


def apply_labels(cache, per_member, members, labels, *, manual=False):
    for f, assignments in labels:
        if not 0 <= f < len(cache) or len(set(assignments.values())) != len(assignments):
            raise ValueError(f"Invalid labels at frame {f}")
        data = cache[f]
        indices = {d["track_id"]: i for i, d in enumerate(data["dets"])}
        for raw_id, mid in assignments.items():
            if raw_id not in indices:
                if manual:
                    raise ValueError(f"Manual detection {raw_id} unavailable at frame {f}")
                continue
            di = indices[raw_id]
            tid = members[mid]
            for track in per_member.values():
                if f in track and track[f]["_det_idx"] == di:
                    del track[f]
            x, y = data["xy"][di]
            obs = make_visible_obs(f, tid, mid, data["dets"][di], data["guarded"][di], float(x), float(y), di)
            obs["_manual"] = manual
            per_member[tid][f] = obs

def identity_report(doc, raw, manual):
    """Group potential ID switches for video review. Crossings alone are not proof."""

    events, latest = [], {}
    previous, hidden, owners = {}, {}, {}
    checked = 0

    def flag(reason, people, start, end):
        key = (reason, tuple(sorted(people)))
        if key in latest and start <= latest[key]["end"] + 0.3:
            latest[key]["end"] = end
            return
        event = dict(reason=reason, members=key[1], start=start, end=end)
        events.append(event)
        latest[key] = event

    for frame in doc["frames"]:
        i, t = frame["frame_idx"], frame["t"]
        boxes = {tuple(round(c, 1) for c in d["bbox"]): d for d in raw[i]["detections"]}
        observed = {}
        for d in frame["dancers"]:
            mid = d["member_id"]
            if not d["visible"]:
                if mid in hidden:
                    start = hidden.pop(mid)
                    if t - start >= 0.5:
                        flag("occlusion", [mid], start, t)
                continue
            if d["occluded"]:
                hidden.setdefault(mid, t)
                continue
            if mid in hidden:
                start = hidden.pop(mid)
                if t - start >= 0.5:
                    flag("occlusion", [mid], start, t)
            det = boxes.get(tuple(d["bbox"]))
            if det:
                observed[mid] = det
            if mid in previous:
                old, old_det = previous[mid]
                if dist((old["x"], old["y"]), (d["x"], d["y"])) > 0.5:
                    flag("teleport", [mid], t, t)
                if det and old_det and det["track_id"] != old_det["track_id"]:
                    for field in ("bib_lab", "pants_lab"):
                        if det.get(field) and old_det.get(field) and dist(det[field], old_det[field]) > 35:
                            flag("appearance_change", [mid], t, t)
                            break
        for rid, mid in manual.get(i, {}).items():
            checked += 1
            if observed.get(mid, {}).get("track_id") != rid:
                flag("manual_mismatch", [mid], t, t)
        # The detector can keep one ID as two dancers pass through each
        # other. Report the handoff even if only one was visible at a time.
        for mid, det in observed.items():
            rid = det["track_id"]
            if rid in owners:
                other, last = owners[rid]
                if other != mid and t - last < 0.75:
                    flag("raw_id_handoff", [other, mid], last, t)
            owners[rid] = (mid, t)
        for a, b in combinations(observed, 2):
            if iou(observed[a]["bbox"], observed[b]["bbox"]) > 0.4:
                flag("overlap_check", [a, b], t, t)
        previous = {d["member_id"]: (d, observed.get(d["member_id"])) for d in frame["dancers"]
                    if d["visible"] and not d["occluded"]}
    for mid, start in hidden.items():
        if t - start >= 0.5:
            flag("occlusion", [mid], start, t)
    return {"manual_checked": checked, "events": sorted(events, key=lambda e: e["start"])}
