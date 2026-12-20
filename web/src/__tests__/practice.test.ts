import { describe, expect, it } from "vitest";
import { playbackDuration } from "../hooks/usePlayback";
import { createDemoFormationDocument } from "../lib/demoFormation";
import { trimPractice } from "../lib/songLoader";
import { practiceClock, type VideoClock } from "../lib/videoClock";
import { labelAt, placeLabels } from "../lib/memberLabels";

describe("practice playback", () => {
  it("keeps the raw video clock aligned when seeking, looping and replaying", () => {
    let raw = 11;
    const clock = practiceClock({
      now: () => raw, duration: () => 267, seek: (time: number) => { raw = time; },
    } as VideoClock, 11);
    expect(clock.now()).toBe(0);
    clock.seek(45);
    expect(raw).toBe(56);
    expect(clock.now()).toBe(45);
    clock.seek(0);
    expect(raw).toBe(11);
  });

  it("rebases frames, beats, waveforms and sections to the new start", () => {
    const doc = createDemoFormationDocument();
    doc.audio.beats = [1, 3, 3.5, 5];
    doc.audio.beat_positions = [2, 3, 4, 1];
    doc.audio.segments = [{ start: 0, end: 2, label: "intro" }, { start: 2, end: 8, label: "A" }];
    const clip = trimPractice(doc, 5, 3);
    expect(clip.video.duration_sec).toBe(2);
    expect(clip.frames[0]).toMatchObject({ t: 0, frame_idx: 0 });
    expect(clip.frames.every((f, i) => f.frame_idx === i && f.t <= 2)).toBe(true);
    expect(clip.audio.beats).toEqual([0, 0.5]);
    expect(clip.audio.beat_positions).toEqual([3, 4]);
    expect(clip.audio.rms_30hz).toEqual(doc.audio.rms_30hz?.slice(90, 150));
    expect(clip.audio.segments).toEqual([{ start: 0, end: 2, label: "A" }]);
  });

  it("keeps the practice end when the video reports its full duration", () => {
    expect(playbackDuration(95, 148.015, 95)).toBe(95);
    expect(playbackDuration(148.015, 0, 95)).toBe(95);
    expect(playbackDuration(95, 148.015)).toBe(148.015);
  });

  it("clips frames, waveform, sections and beats without modifying the original", () => {
    const doc = createDemoFormationDocument();
    doc.audio.segments = [{ start: 0, end: 12, label: "A" }, { start: 12, end: 20, label: "B" }];
    const cut = trimPractice(doc, 10);
    expect(cut.video.duration_sec).toBe(10);
    expect(cut.frames.at(-1)?.t).toBeLessThanOrEqual(10);
    expect(cut.video.frame_count).toBe(cut.frames.length);
    expect(cut.audio.segments).toEqual([{ start: 0, end: 10, label: "A" }]);
    expect(cut.audio.rms_30hz).toHaveLength(300);
    expect(cut.audio.beats.every(t => t < 10)).toBe(true);
    expect(cut.audio.bars_8count.every(b => b.end_sec <= 10)).toBe(true);
    expect(trimPractice(doc)).toBe(doc);
    expect(doc.video.duration_sec).toBe(24);
  });
});

it("keeps nine overlapping labels individually selectable", () => {
  const labels = Array.from({ length: 9 }, (_, i) => ({
    trackId: i + 1, text: "member", width: 82, x: 160, y: 98, color: "#fff",
    estimated: i > 0, selected: false, dimmed: false,
  }));
  const boxes = placeLabels(labels, { x: 0, y: 0, w: 320, h: 180 }, true);
  for (const box of boxes) {
    expect(labelAt(boxes, box.x + box.w / 2, box.y + box.h / 2)).toBe(box.trackId);
    expect(boxes.filter(other => Math.abs(box.x - other.x) < box.w && Math.abs(box.y - other.y) < box.h)).toHaveLength(1);
  }
});
