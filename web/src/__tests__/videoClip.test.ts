import { describe, expect, it, vi } from "vitest";
import songs from "../../public/songs/index.json";
import { resolvePracticeVideos, videoClipTime, type SongVideoSource } from "../lib/songLoader";

function source(id: string): SongVideoSource {
  return songs.flatMap<SongVideoSource>(song => song.videos ?? []).find(video => video.id === id)!;
}

describe("synchronized reference videos", () => {
  it("uses the synchronized live clock when Pages has no local recordings", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    try {
      const solo = await resolvePracticeVideos(songs.find(s => s.id === "BV1FATX6qESU")!);
      expect(solo.videos?.[0].youtubeId).toBe("rU6rswE_bec");
      expect(solo.videos?.[0].offsetSec).toBe(-0.353);
      expect(solo.videos?.some(v => v.localUrl)).toBe(false);
      expect(solo.videos?.filter(v => v.bilibiliId)).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps the short TOKIMEKI Runners MV out of the full song's second verse", () => {
    const mv = source("ab_1Nqrxz74");
    expect(videoClipTime(mv, 1.76).seconds).toBeCloseTo(2.213);
    expect(videoClipTime(mv, 96).active).toBe(false);
    expect(videoClipTime(source("ReSNKWhQPws"), 279.96).seconds).toBeCloseTo(278.776);
  });

  it("uses the solo recording as the tracking timeline for both Osaka Live sources", () => {
    const solo = songs.find(s => s.id === "BV1FATX6qESU")!;
    expect(solo.trackingSourceId).toBe(source(solo.id).bilibiliId);
    expect(videoClipTime(source(solo.id), 61.28).seconds).toBeCloseTo(61.28);
    expect(videoClipTime(source("BV1kBEp6nETE"), 61.28).seconds).toBeCloseTo(59.778);
  });

  it("follows the TV edit and reverses cuts when seeking back", () => {
    const fes = source("BV1Hz1xzrEq6");
    expect(videoClipTime(fes, 90).seconds).toBeCloseTo(189.464);
    expect(videoClipTime(fes, 50).seconds).toBeCloseTo(48.22);
    expect(videoClipTime(source("_XG9eHu57wE"), 80).seconds).toBeCloseTo(88.1);
  });

  it("maps the trimmed dance focus timeline to the tracking file", () => {
    const song = songs.find(s => s.id === "aeG8SRFnLr4")!;
    const focus = source("GqePp8gJB_M");
    expect(focus.trackingFile).toBe("songs/GqePp8gJB_M.tracking.json");
    expect(videoClipTime(focus, song.trimStartSec!).seconds).toBeCloseTo(1.91);
    expect(videoClipTime(focus, song.trimStartSec! + 30).seconds).toBeCloseTo(31.91);
  });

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
