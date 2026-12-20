import { describe, expect, it } from "vitest";
import songs from "../../public/songs/index.json";
import { videoClipTime, type SongVideoSource } from "../lib/songLoader";

function source(id: string): SongVideoSource {
  return songs.flatMap<SongVideoSource>(song => song.videos ?? []).find(video => video.id === id)!;
}

describe("synchronized reference videos", () => {
  it("skips the Snow halation story at both ends, even after seeking", () => {
    const mv = source("vJ3jNTH2QL0");
    expect(videoClipTime(mv, 0)).toEqual({ seconds: 65, active: false, wait: 11 });
    expect(videoClipTime(mv, 267).active).toBe(false);
    expect(videoClipTime(mv, 60).seconds).toBeCloseTo(114.22);
    expect(videoClipTime(mv, 11).active).toBe(true);
    expect(videoClipTime(mv, 11, 50).active).toBe(false);
  });

  it("stops before the game promotion and waits for the short CM", () => {
    const mv = source("AstXx7hOPvU");
    expect(videoClipTime(mv, 92).active).toBe(true);
    expect(videoClipTime(mv, 93).active).toBe(false);
    const cm = source("9YhXs9b_ZIE");
    expect(videoClipTime(cm, 32).active).toBe(false);
    expect(videoClipTime(cm, 42.33).seconds).toBeCloseTo(10);
    expect(videoClipTime(cm, 92.33).active).toBe(false);
  });

  it("keeps the Liella! offset", () => {
    expect(videoClipTime(source("_rLihz4cQ4E"), 55).seconds).toBeCloseTo(54.745);
  });
});
