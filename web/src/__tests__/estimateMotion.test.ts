import { describe, expect, it } from "vitest";
import type { DancerObservation, Keypoint } from "@shared/schema/formation.ts";
import { createDemoFormationDocument } from "../lib/demoFormation";
import { estimateMotion } from "../lib/estimateMotion";

function dancer(id: number, x: number, arm: number, occluded = false): DancerObservation {
  return {
    track_id: id, member_id: String(id), x: 0, y: 1, raw_x: 0, raw_y: 1,
    foot_uv: [x, 200], bbox: [x - 30, 100, x + 30, 200], occluded,
    heading: 0, confidence: 1,
    keypoints: Array.from({ length: 17 }, (_, i): Keypoint =>
      [x + (i === 9 ? arm : 0), 110 + i * 5, occluded ? 0 : 1]),
  };
}

function gap(end: number, peers: DancerObservation[] = []) {
  const middle = [dancer(1, 250, 0, true), ...peers];
  const doc = createDemoFormationDocument();
  doc.frames = [
    { frame_idx: 0, t: 0, dancers: [dancer(1, 100, -10)] },
    { frame_idx: 1, t: end / 2, dancers: middle },
    { frame_idx: 2, t: end, dancers: [dancer(1, 300, 30)] },
  ];
  return { doc, middle };
}

describe("motion estimates", () => {
  it("bridges a short occlusion relative to the moving dancer without changing observations", () => {
    const { doc, middle } = gap(0.4);
    const pose = estimateMotion(doc, middle, 0.2).get(1);
    expect(pose?.[9]).toEqual([260, 155]);
    expect(middle[0].keypoints[9][2]).toBe(0);
    expect(estimateMotion(doc, doc.frames[0].dancers, 0).size).toBe(0);
  });

  it("uses a synchronized group during a long gap and ignores a soloist", () => {
    const { doc, middle } = gap(3, [dancer(2, 400, 40), dancer(3, 500, 41),
      dancer(4, 600, 39), dancer(5, 700, -150)]);
    const pose = estimateMotion(doc, middle, 1.5);
    expect(pose.size).toBe(1);
    expect(pose.get(1)?.[9]).toEqual([290, 155]);
  });

  it("skips unsupported guesses and offstage dancers", () => {
    const { doc, middle } = gap(3, [dancer(2, 400, 40), dancer(3, 500, 40)]);
    expect(estimateMotion(doc, middle, 1.5).size).toBe(0);
    middle[0].visible = false;
    expect(estimateMotion(doc, middle, 0.05).size).toBe(0);
  });
});
