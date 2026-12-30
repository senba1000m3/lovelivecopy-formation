import { describe, expect, it } from "vitest";
import {
  DEFAULT_VIEWER_PREFERENCES,
  loadLastSongId,
  loadSongViewState,
  loadViewerPreferences,
  saveLastSongId,
  saveSongViewState,
  saveViewerPreferences,
} from "../lib/preferences";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("preferences persistence", () => {
  it("returns defaults when storage is empty or corrupted", () => {
    const storage = makeMemoryStorage();
    expect(loadViewerPreferences(storage)).toEqual(DEFAULT_VIEWER_PREFERENCES);
    storage.setItem("formation:prefs:v1", "{bad-json");
    expect(loadViewerPreferences(storage)).toEqual(DEFAULT_VIEWER_PREFERENCES);
  });

  it("saves and restores viewer preferences with bounds clamping", () => {
    const storage = makeMemoryStorage();
    saveViewerPreferences(
      {
        mirror: true,
        showOverlay: false,
        motionEnabled: true,
        silhouetteMode: true,
        backShade: false,
        follow: false,
        splitMode: 4,
        videoDelayMs: 150,
        videoOpacity: 0.45,
        skeletonOpacity: 0.65,
        skeletonScale: 1.8,
        hideSlotHeaders: true,
        assignMode: true,
      },
      storage,
    );
    expect(loadViewerPreferences(storage)).toEqual({
      mirror: true,
      showOverlay: false,
      motionEnabled: true,
      silhouetteMode: true,
      backShade: false,
      follow: false,
      splitMode: 4,
      videoDelayMs: 150,
      videoOpacity: 0.45,
      skeletonOpacity: 0.65,
      skeletonScale: 1.8,
      hideSlotHeaders: true,
      assignMode: true,
    });
  });

  it("starts without Bluetooth compensation and bounds saved delay in milliseconds", () => {
    const storage = makeMemoryStorage();
    for (const [value, expected] of [[undefined, 0], [-10, 0], [700, 500], [150, 150]]) {
      storage.setItem("formation:prefs:v1", JSON.stringify({ videoDelayMs: value }));
      expect(loadViewerPreferences(storage).videoDelayMs).toBe(expected);
    }
  });

  it("saves and restores last song id and per-song slot/focus state", () => {
    const storage = makeMemoryStorage();
    expect(loadLastSongId(storage)).toBeNull();
    saveLastSongId("wgsIbUoWqQM", storage);
    expect(loadLastSongId(storage)).toBe("wgsIbUoWqQM");

    saveSongViewState(
      "wgsIbUoWqQM",
      {
        firstSlot: "main",
        slotChoices: ["gq6PHezpXdQ", "radar", "3d"],
        focusMemberId: "ayumu",
      },
      storage,
    );
    expect(loadSongViewState("wgsIbUoWqQM", storage)).toEqual({
      firstSlot: "main",
      slotChoices: ["gq6PHezpXdQ", "radar", "3d"],
      focusMemberId: "ayumu",
    });
    expect(loadSongViewState("otherSong", storage)).toEqual({
      firstSlot: "",
      slotChoices: ["", "", ""],
      focusMemberId: null,
    });
  });
});
