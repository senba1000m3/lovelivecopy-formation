import type { DancerObservation, FormationDocument, Vec2 } from "@shared/schema/formation.ts";
import { findBracketFrames } from "./formationLookup";

type Pose = (Vec2 | null)[];
type Sample = { pose: Pose; height: number; t: number };

function sample(d: DancerObservation, t: number): Sample | null {
  if (d.visible === false || d.occluded || d.keypoints.length !== 17) return null;
  const height = d.bbox[3] - d.bbox[1];
  if (height < 10) return null;
  const [u, v] = d.foot_uv;
  const pose = d.keypoints.map(([x, y, c]): Vec2 | null =>
    c >= 0.35 ? [(x - u) / height, (y - v) / height] : null);
  return pose.slice(5).filter(Boolean).length >= 7 ? { pose, height, t } : null;
}

function similar(a: Pose, b: Pose) {
  let count = 0, error = 0, arms = 0;
  for (let i = 5; i < 17; i++) {
    const p = a[i], q = b[i];
    if (!p || !q) continue;
    error += Math.hypot(p[0] - q[0], p[1] - q[1]);
    count++;
    if (i >= 7 && i <= 10) arms++;
  }
  return count >= 8 && arms >= 2 && error / count < 0.105;
}

function groupPose(samples: Sample[]): Pose | null {
  const groups = samples.map(s => samples.filter(p => similar(s.pose, p.pose)));
  groups.sort((a, b) => b.length - a.length);
  const best = groups[0];
  if (!best || best.length < 3 || best.length <= samples.length / 2) return null;
  return best[0].pose.map((_, i): Vec2 | null => {
    const points = best.map(s => s.pose[i]).filter((p): p is Vec2 => p !== null);
    if (points.length < 2) return null;
    const median = (axis: 0 | 1) => {
      const values = points.map(p => p[axis]).sort((a, b) => a - b);
      return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
    };
    return [median(0), median(1)];
  });
}

function mix(a: Vec2, b: Vec2, t: number): Vec2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const limbPairs = [[5, 7], [6, 8], [7, 9], [8, 10], [11, 13], [12, 14], [13, 15], [14, 16]];

function missingJoints(doc: FormationDocument, d: DancerObservation, index: number, t: number) {
  const pose: Pose = Array(17).fill(null);
  const height = d.bbox[3] - d.bbox[1];
  if (height < 10 || d.keypoints.length !== 17) return pose;
  for (const [parent, joint] of limbPairs) {
    if (d.keypoints[joint][2] >= 0.3) continue;
    const root = d.keypoints[parent];
    const origin = root[2] >= 0.3 ? root : pose[parent];
    if (!origin) continue;
    const nearest = (step: number) => {
      for (let i = index + (step > 0 ? 1 : 0); i >= 0 && i < doc.frames.length; i += step) {
        const f = doc.frames[i];
        if (Math.abs(f.t - t) > 0.25) break;
        const obs = f.dancers.find(x => x.track_id === d.track_id);
        if (!obs || obs.visible === false || obs.occluded) break;
        const a = obs.keypoints[parent], b = obs.keypoints[joint];
        if (!a || !b || Math.min(a[2], b[2]) < 0.45) continue;
        const h = obs.bbox[3] - obs.bbox[1];
        if (h < height * 0.7 || h > height * 1.4 ||
            Math.hypot(a[0] - origin[0], a[1] - origin[1]) > height * 0.45) break;
        return { t: f.t, x: (b[0] - a[0]) / h, y: (b[1] - a[1]) / h };
      }
    };
    const a = nearest(-1), b = nearest(1);
    if (!a || !b || b.t <= a.t || b.t - a.t > 0.3) continue;
    const alpha = (t - a.t) / (b.t - a.t);
    const x = a.x + (b.x - a.x) * alpha, y = a.y + (b.y - a.y) * alpha;
    if (Math.hypot(x, y) > 0.36) continue;
    pose[joint] = [origin[0] + height * x, origin[1] + height * y];
  }
  return pose;
}

export function estimateMotion(doc: FormationDocument, dancers: DancerObservation[], t: number) {
  const estimates = new Map<number, Pose>();
  const { prev } = findBracketFrames(doc.frames, t);
  if (!prev) return estimates;
  const index = doc.frames[prev.frame_idx] === prev ? prev.frame_idx : doc.frames.indexOf(prev);
  for (const d of dancers) {
    if (d.occluded || d.visible === false || !d.keypoints.some((p, i) => i >= 7 && p[2] < 0.3)) continue;
    const pose = missingJoints(doc, d, index, t);
    if (pose.some(Boolean)) estimates.set(d.track_id, pose);
  }
  if (!dancers.some(d => d.occluded && d.visible !== false)) return estimates;
  const peers = dancers.map(d => sample(d, t)).filter((s): s is Sample => s !== null);
  const group = groupPose(peers);

  for (const d of dancers) {
    if (!d.occluded || d.visible === false || d.outOfShot) continue;
    const nearest = (step: number) => {
      for (let i = index + (step > 0 ? 1 : 0); i >= 0 && i < doc.frames.length; i += step) {
        const frame = doc.frames[i];
        if (Math.abs(frame.t - t) > 8) break;
        const other = frame.dancers.find(p => p.track_id === d.track_id);
        if (!other || other.visible === false || other.outOfShot) break;
        const ref = sample(other, frame.t);
        if (ref) return ref;
      }
      return null;
    };
    const before = nearest(-1), after = nearest(1);
    if (!before || !after || after.t <= before.t) continue;
    const span = after.t - before.t;
    const alpha = (t - before.t) / span;
    const height = before.height + alpha * (after.height - before.height);
    const edge = Math.min(t - before.t, after.t - t);
    if (span > 0.8 && edge > 0.25 && !group) continue;
    const weight = group && span > 0.45 ? Math.min(1, edge / 0.22, (span - 0.45) / 0.35) : 0;
    const pose = before.pose.map((a, i): Vec2 | null => {
      const b = after.pose[i];
      const shared = group?.[i];
      let p = a && b ? mix(a, b, alpha) : null;
      if (shared && weight > 0) p = p ? mix(p, shared, weight) : shared;
      else if (span > 0.8 && edge > 0.25) return null;
      if (!p) return null;
      return [d.foot_uv[0] + p[0] * height, d.foot_uv[1] + p[1] * height];
    });
    if (pose.some(Boolean)) estimates.set(d.track_id, pose);
  }
  return estimates;
}
