import { describe, expect, it, vi } from "vitest";
import songs from "../../public/songs/index.json";
import { resolvePracticeVideos, videoClipTime, type SongVideoSource } from "../lib/songLoader";
import { applyUnlockedUrls, relockVideos } from "../lib/unlockVideos";

function source(id: string): SongVideoSource {
  return songs.flatMap<SongVideoSource>(song => song.videos ?? []).find(video => video.id === id)!;
}

describe("synchronized reference videos", () => {
  it("uses the protected cloud copy only when unlocked and no local file exists", async () => {
    const song = songs.find(s => s.id === "aeG8SRFnLr4")!;
    const url = "https://example.com/practice.mp4";
    const [unlocked] = applyUnlockedUrls([song], { [song.id]: url });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    try {
      expect((await resolvePracticeVideos(unlocked)).videos?.[0].mediaUrl).toBe(url);
      const [locked] = relockVideos([unlocked]);
      const main = (await resolvePracticeVideos(locked)).videos?.[0];
      expect(main?.mediaUrl).toBeUndefined();
      expect(main?.youtubeId).toBe(song.id);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { headers: { "Content-Type": "video/mp4" } })));
      const local = (await resolvePracticeVideos(unlocked)).videos?.[0];
      expect(local?.localUrl).toMatch(/aeG8SRFnLr4\.mp4$/);
      expect(local?.mediaUrl).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("uses local MP4s for single-camera songs and tracked references", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { headers: { "Content-Type": "video/mp4" } })));
    try {
      const single = await resolvePracticeVideos(songs.find(s => s.id === "NipPR9qulwg")!);
      expect(single.videos?.[0].localUrl).toMatch(/videos\/NipPR9qulwg\.mp4$/);
      const song = await resolvePracticeVideos(songs.find(s => s.id === "aeG8SRFnLr4")!);
      expect(song.videos?.[0].localUrl).toMatch(/videos\/aeG8SRFnLr4\.mp4$/);
      const focus = song.videos?.find(v => v.id === "GqePp8gJB_M");
      expect(focus?.localUrl).toMatch(/videos\/GqePp8gJB_M\.mp4$/);
      expect(focus?.offsetSec).toBe(-1.09);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("aligns 103期 Fes×LIVE choreography at the opening turn and final chorus", () => {
    const fes = source("9NMrFnUjguM");
    expect(videoClipTime(fes, 6.52).seconds).toBeCloseTo(4.677, 2);
    expect(videoClipTime(fes, 250).seconds).toBeCloseTo(248.028, 2);
    expect(videoClipTime(source("QNESMZEUyi0"), 250).seconds).toBeCloseTo(246.68);
  });
  it("keeps the ド！ド！ド！ skeleton when the local recording is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    try {
      const song = await resolvePracticeVideos(songs.find(s => s.id === "m2mF2kBSY6E")!);
      const main = song.videos![0];
      expect(main.localUrl).toBeUndefined();
      expect(main.youtubeId).toBe(song.id);
      expect(main.flipped).toBe(true);
      expect(main.trackingFile).toBe(song.file);
      for (const video of song.videos!.slice(1)) {
        expect(videoClipTime(video, song.trimStartSec!).active).toBe(false);
        expect(videoClipTime(video, song.trimEndSec!).active).toBe(true);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it.each([200, 404])("excludes protected files even with local response %i", async status => {
    const probe = vi.fn(async () => new Response(null, { status, headers: { "Content-Type": "video/mp4" } }));
    vi.stubGlobal("fetch", probe);
    try {
      const solo = await resolvePracticeVideos(songs.find(s => s.id === "BV1FATX6qESU")!);
      expect(solo.videos?.[0].youtubeId).toBe("rU6rswE_bec");
      expect(Boolean(solo.videos?.[0].localUrl)).toBe(status === 200);
      const tv = await resolvePracticeVideos(songs.find(s => s.id === "3EtwPz1_MGo")!);
      expect([...solo.videos!, ...tv.videos!].some(v => v.id.startsWith("BV") || v.mediaUrl)).toBe(false);
      expect(probe).not.toHaveBeenCalledWith(expect.stringContaining("videos/BV"), expect.anything());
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
    expect(solo.trackingSourceId).toBe(source(solo.id).id);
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
