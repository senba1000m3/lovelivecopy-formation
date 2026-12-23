import { describe, expect, it } from "vitest";
import { createDemoFormationDocument } from "../lib/demoFormation";
import {
  getCountLoopRange,
  getMusicGridState,
  getSegmentStyle,
} from "../lib/musicGrid";

describe("musicGrid", () => {
  it("computes bar, 8-count, downbeat, and section on demo doc", () => {
    const doc = createDemoFormationDocument();
    const dur = doc.video.duration_sec;

    const s0 = getMusicGridState(doc.audio, 0.02, dur);
    expect(s0.barNumber).toBe(1);
    expect(s0.countIn8).toBe(1);
    expect(s0.isDownbeat).toBe(true);
    expect(s0.currentSegment?.label).toBe("intro");
    expect(s0.bpm).toBe(160);

    const s5 = getMusicGridState(doc.audio, 1.52, dur);
    expect(s5.barNumber).toBe(1);
    expect(s5.countIn8).toBe(5);
    expect(s5.isDownbeat).toBe(false);

    const sChorus = getMusicGridState(doc.audio, 12.02, dur);
    expect(sChorus.barNumber).toBe(5);
    expect(sChorus.countIn8).toBe(1);
    expect(sChorus.isDownbeat).toBe(true);
    expect(sChorus.currentSegment?.label).toBe("chorus");
  });

  it("gets and shifts 8-count loop ranges cleanly", () => {
    const doc = createDemoFormationDocument();
    const dur = doc.video.duration_sec;

    const r1 = getCountLoopRange(doc.audio, 1.0, dur);
    expect(r1.start).toBeCloseTo(0);
    expect(r1.end).toBeCloseTo(3);

    const r2 = getCountLoopRange(doc.audio, r1.start, dur, 8, 1);
    expect(r2.start).toBeCloseTo(3);
    expect(r2.end).toBeCloseTo(6);

    const rBack = getCountLoopRange(doc.audio, r1.start, dur, 8, -1);
    expect(rBack.start).toBeCloseTo(0);
  });

  it("uses actual bar boundaries for longer loops and clips them at the song end", () => {
    const { audio } = createDemoFormationDocument();
    const times = [0, 3, 6.2, 9, 11.8, 15];
    audio.bars_8count = times.slice(1).map((end_sec, i) => ({
      index: i + 1, start_sec: times[i], end_sec,
    }));
    expect(getCountLoopRange(audio, 1, 15, 16)).toEqual({ start: 0, end: 6.2 });
    expect(getCountLoopRange(audio, 0, 15, 16, 1)).toEqual({ start: 3, end: 9 });
    expect(getCountLoopRange(audio, 3, 15, 24)).toEqual({ start: 3, end: 11.8 });
    expect(getCountLoopRange(audio, 3, 15, 32)).toEqual({ start: 3, end: 15 });
    expect(getCountLoopRange(audio, 10, 14, 32)).toEqual({ start: 9, end: 14 });
    expect(getCountLoopRange(audio, 0, 15, 64)).toEqual({ start: 0, end: 15 });
  });

  it("maps section labels to distinct styles", () => {
    expect(getSegmentStyle("pre-chorus").accent).not.toBe(
      getSegmentStyle("chorus").accent,
    );
    expect(getSegmentStyle("intro").accent).not.toBe(
      getSegmentStyle("verse").accent,
    );
    expect(getSegmentStyle("unknown_part").accent).toBe("#94a3b8");
  });
});
