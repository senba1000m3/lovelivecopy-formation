import type { DancerObservation, FormationDocument, Vec2 } from "@shared/schema/formation.ts";
import { findBracketFrames } from "./formationLookup";

// Screen-space estimates are deliberately separate from observed keypoints.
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
  // Require agreement among at least three dancers. Ignore solos and ties
  // between groups performing different choreography.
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

export function estimateMotion(doc: FormationDocument, dancers: DancerObservation[], t: number) {
  const estimates = new Map<number, Pose>();
  if (!dancers.some(d => d.occluded && d.visible !== false)) return estimates;
  const { prev } = findBracketFrames(doc.frames, t);
  if (!prev) return estimates;
  const index = doc.frames[prev.frame_idx] === prev ? prev.frame_idx : doc.frames.indexOf(prev);
  const peers = dancers.map(d => sample(d, t)).filter((s): s is Sample => s !== null);
  const group = groupPose(peers);

  for (const d of dancers) {
    if (!d.occluded || d.visible === false) continue;
    const nearest = (step: number) => {
      for (let i = index + (step > 0 ? 1 : 0); i >= 0 && i < doc.frames.length; i += step) {
        const frame = doc.frames[i];
        if (Math.abs(frame.t - t) > 8) break;
        const other = frame.dancers.find(p => p.track_id === d.track_id);
        if (!other || other.visible === false) break;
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
    // Bridge short gaps directly. In longer gaps fade to the shared dance
    // only where the group agrees, never freeze a pose for several seconds.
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
