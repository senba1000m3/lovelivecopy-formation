import { expect, it } from "vitest";
import { syncMutedVideo } from "../lib/syncMutedVideo";

it("recovers from decoder lag without seeking again during continuous playback", () => {
  const video = { currentTime: 4.6, playbackRate: 1, paused: false } as HTMLVideoElement;
  const lastSeek = { current: -Infinity };
  syncMutedVideo(video, 5, true, 1, lastSeek, false);
  expect(video.currentTime).toBe(4.6);
  expect(video.playbackRate).toBeGreaterThan(1);
  expect(lastSeek.current).toBe(-Infinity);
  video.currentTime = 5;
  syncMutedVideo(video, 5, true, 1, lastSeek, false);
  expect(video.playbackRate).toBe(1);
});

it("follows a loop jump immediately and aligns a paused frame at half speed", () => {
  const video = { currentTime: 5, playbackRate: 0.5, paused: false } as HTMLVideoElement;
  const lastSeek = { current: performance.now() };
  syncMutedVideo(video, 4.5, true, 0.5, lastSeek, true);
  expect(video.currentTime).toBe(4.5);
  const paused = { currentTime: 4.5, playbackRate: 0.5, paused: true } as HTMLVideoElement;
  syncMutedVideo(paused, 4.55, false, 0.5, lastSeek, true);
  expect(paused.currentTime).toBe(4.55);
});
