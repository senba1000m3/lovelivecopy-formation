from __future__ import annotations

import hashlib
import json
import pickle
from pathlib import Path

import numpy as np

from shared.schema.formation import (
    DancerObservation,
    FormationDocument,
    FrameData,
    Member,
    StageConfig,
    VideoMetadata,
)

from .appearance import extract_or_load_torso_features, load_prototypes, load_seed_keyframes
from .audio import build_audio_grid
from .calibration import calibration_from_points, load_homography
from .height_guard import fit_perspective_height_model
from .reviewed import identity_report
from .occlusion_keypoints import clean_all_keypoints
from .occlusion_speed import final_speed_clamp
from .jump_filter import process_jumps_and_smooth
from .identity import load_manual_keyframes
from .paths import ROSTER_PATH, VideoPaths
from .pose_lift import build_member_keypoints_tensor, load_pose3d_npz, verify_pose3d_axes
from .smoothing import ensure_all_10_on_stage
from .stitcher import stitch_member_trajectories
from .verify import check_formation_invariants, compute_trajectory_metrics


def _round_kpts(kpts):
    return [(round(k[0], 1), round(k[1], 1), round(k[2], 3)) for k in kpts]


def _round_pose3d(pose):
    return [(round(float(p[0]), 3), round(float(p[1]), 3), round(float(p[2]), 3)) for p in pose]


def _signature(*files: Path) -> str:
    digest = hashlib.sha1()
    for f in files:
        digest.update(f.read_bytes() if f.stat().st_size < 5_000_000 else f"{f.name}:{f.stat().st_size}".encode())
    return digest.hexdigest()


def _stitched(paths: VideoPaths, raw: dict, features, prototypes, keyframe_gt, matrix, h_model, fps, frame_times):
    cache = paths.file("stitched.pkl")
    sig = _signature(paths.raw_tracks, paths.prototypes, paths.features)
    manual = load_manual_keyframes(paths.manual_keyframes)
    review_path = paths.review
    review = json.loads(review_path.read_text()) if review_path.exists() else None
    if review and review.get("raw_sha256") and hashlib.sha256(paths.raw_tracks.read_bytes()).hexdigest() != review["raw_sha256"]:
        raise ValueError("Raw tracks changed. Recheck reviewed ID ranges before applying them.")
    if review and any(not review.get("first_dance_frame", 0) <= f <= review["last_dance_frame"] for f in manual):
        raise ValueError("Manual label outside the reviewed dance interval")
    sig = (sig, manual, review, matrix.tobytes(), h_model.max_height, "bracketed-floor-v1")
    if cache.exists():
        stored_sig, payload = pickle.loads(cache.read_bytes())
        if stored_sig == sig:
            return payload
    trajectories, stitch_stats = stitch_member_trajectories(
        raw_frames=raw["frames"], features=features, prototypes=prototypes, matrix=matrix,
        height_model=h_model, fps=fps, keyframe_gt={**keyframe_gt, **manual}, manual=manual, review=review,
    )
    trajectories, jump_stats = process_jumps_and_smooth(trajectories, fps=fps, frame_times=frame_times, height_model=h_model)
    payload = (trajectories, stitch_stats, jump_stats)
    cache.write_bytes(pickle.dumps((sig, payload), protocol=pickle.HIGHEST_PROTOCOL))
    return payload


def _dancers_by_frame(trajectories: dict[int, list[dict]]) -> dict[int, list[DancerObservation]]:
    per_frame: dict[int, list[DancerObservation]] = {}
    for tid in sorted(trajectories):
        for item in trajectories[tid]:
            vis = bool(item.get("visible", True))
            raw_p3 = item.get("pose_3d")
            per_frame.setdefault(int(item["frame_idx"]), []).append(
                DancerObservation(
                    track_id=tid,
                    member_id=item["member_id"],
                    x=round(float(item["x"]), 3),
                    y=round(float(item["y"]), 3),
                    z=round(float(item["z"]), 3),
                    is_airborne=bool(item["is_airborne"]),
                    occluded=bool(item.get("occluded", False)),
                    visible=vis,
                    partial=bool(item.get("partial", False)),
                    anchor=item.get("anchor"),
                    raw_x=round(float(item["raw_x"]), 3),
                    raw_y=round(float(item["raw_y"]), 3),
                    heading=round(float(item["heading"]), 4),
                    bbox=tuple(round(v, 1) for v in item["bbox"]),
                    foot_uv=(round(float(item["foot_uv"][0]), 1), round(float(item["foot_uv"][1]), 1)),
                    keypoints=_round_kpts(item["keypoints"]),
                    pose_3d=_round_pose3d(raw_p3) if (vis and raw_p3 is not None) else None,
                    confidence=round(float(item["confidence"]), 4),
                )
            )
    return per_frame


def _export_kpts(frames: list[FrameData], num_members: int, out: Path) -> None:
    frame_dicts = [
        {
            "frame_idx": f.frame_idx,
            "dancers": [{"track_id": d.track_id, "visible": d.visible, "keypoints": d.keypoints} for d in f.dancers],
        }
        for f in frames
    ]
    tensor, present, track_ids = build_member_keypoints_tensor(frame_dicts, num_members=num_members)
    np.savez_compressed(out, keypoints_coco=tensor, present_mask=present, track_ids=np.array(track_ids, dtype=np.int32))


def build_formation(paths: VideoPaths, title: str, with_pose3d: bool, roster_path: Path = ROSTER_PATH, *, export_2d: bool = False) -> dict:
    raw = json.loads(paths.raw_tracks.read_text())
    raw_frames, vmeta = raw["frames"], raw["video"]
    fps, duration_sec = float(vmeta["fps"]), float(vmeta["duration_sec"])
    review = json.loads(paths.review.read_text()) if paths.review.exists() else {}
    calibration, matrix = (calibration_from_points(review["calibration"]) if "calibration" in review
                           else load_homography(paths.homography))
    roster = [Member.model_validate(item) for item in json.loads(roster_path.read_text(encoding="utf-8"))]
    h_model = fit_perspective_height_model(raw_frames)
    features = extract_or_load_torso_features(paths.video, raw_frames, paths.features)
    prototypes, _, _ = load_prototypes(paths.prototypes)
    keyframe_gt = load_seed_keyframes(paths.prototypes)
    frame_times = [float(fr.get("t", fr["frame_idx"] / fps)) for fr in raw_frames]

    trajectories, stitch_stats, jump_stats = _stitched(
        paths, raw, features, prototypes, keyframe_gt, matrix, h_model, fps, frame_times
    )

    poses, masks, kpts_cache, pose3d_report = {}, {}, {}, None
    if with_pose3d:
        poses, masks, kpts_cache = load_pose3d_npz(paths.pose3d)
        tids = sorted(poses)
        pose3d_report = verify_pose3d_axes(np.stack([poses[t] for t in tids]), np.stack([masks[t] for t in tids]))

    active = [int(fr["frame_idx"]) for fr in raw_frames if fr["detections"]]
    active_range = (min(active), max(active)) if active else (0, max(0, len(raw_frames) - 1))
    if "reviewed_through" in stitch_stats:
        active_range = (stitch_stats.get("reviewed_from", 0), stitch_stats["reviewed_through"])
    stage_fill_stats = ensure_all_10_on_stage(
        trajectories=trajectories, fps=fps, active_start=active_range[0], active_end=active_range[1],
        poses_by_tid=poses, masks_by_tid=masks, frame_times=frame_times, cached_kpts_by_tid=kpts_cache, matrix=matrix,
    )

    per_frame = _dancers_by_frame(trajectories)
    frames = [
        FrameData(frame_idx=int(fr["frame_idx"]), t=round(float(fr["t"]), 4), dancers=per_frame.get(int(fr["frame_idx"]), []))
        for fr in raw_frames
    ]
    report = {"stitch": stitch_stats, "jumps": jump_stats, "stage_fill": stage_fill_stats, "pose3d": pose3d_report}
    if not with_pose3d and not export_2d:
        _export_kpts(frames, len(roster), paths.kpts)
        return report

    doc = FormationDocument(
        video=VideoMetadata(
            title=title, source_url=f"https://www.youtube.com/watch?v={paths.video_id}" if export_2d else None,
            filename=vmeta["filename"], fps=fps, width=int(vmeta["width"]), height=int(vmeta["height"]),
            duration_sec=duration_sec, frame_count=int(vmeta["frame_count"]), sample_stride=1,
        ),
        stage=StageConfig(width_m=10.0, depth_m=6.0, numbering_step_m=1.0, homography=calibration),
        audio=build_audio_grid(paths.audio, paths.music, duration_sec=duration_sec),
        roster=roster,
        track_member_map={str(m.number): m.id for m in roster},
        frames=frames,
        conflicts=[],
    )
    data = doc.model_dump(mode="json")
    if export_2d:
        report["keypoints_cleaned"] = clean_all_keypoints(data, raw_frames)
        if review:
            for start, end in review.get("closeups", []):
                if not active_range[0] < start <= end < active_range[1]:
                    raise ValueError("Close-up needs a wide shot on each side")
                before, after = data["frames"][start - 1], data["frames"][end + 1]
                for j in range(start, end + 1):
                    weight = (j - start + 1) / (end - start + 2)
                    for d, a, b in zip(data["frames"][j]["dancers"], before["dancers"], after["dancers"], strict=True):
                        for axis in ("x", "y"):
                            d[axis] = round(a[axis] + weight * (b[axis] - a[axis]), 3)
                        d.update(z=0.0, is_airborne=False)
            report["stage_steps_adjusted"] = final_speed_clamp(data, fps)
        doc = FormationDocument.model_validate(data)
    audit = identity_report(data, raw_frames, load_manual_keyframes(paths.manual_keyframes))
    paths.file("identity_review.json").write_text(json.dumps(audit, indent=2))
    if any(e["reason"] == "manual_mismatch" for e in audit["events"]):
        raise ValueError("Manual assignment changed during smoothing. See identity_review.json")
    paths.formation_raw.write_text(json.dumps(data, separators=(",", ":")))
    metrics = compute_trajectory_metrics(doc, active_range=active_range, height_model=h_model)
    report["metrics"] = metrics
    report["invariant_failures"] = check_formation_invariants(doc, metrics)
    return report
