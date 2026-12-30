export interface ViewerPreferences {
  mirror: boolean;
  showOverlay: boolean;
  motionEnabled: boolean;
  silhouetteMode: boolean;
  backShade: boolean;
  follow: boolean;
  splitMode: 1 | 2 | 4;
  videoDelayMs: number;
  videoOpacity: number;
  skeletonOpacity: number;
  skeletonScale: number;
  hideSlotHeaders: boolean;
  assignMode: boolean;
}

export interface SongViewState {
  firstSlot: string;
  slotChoices: [string, string, string];
  focusMemberId: string | null;
}

export const PREFS_STORAGE_KEY = "formation:prefs:v1";
export const LAST_SONG_STORAGE_KEY = "formation:lastSong:v1";
export const SONG_STATE_PREFIX = "formation:songState:";

export const DEFAULT_VIEWER_PREFERENCES: ViewerPreferences = {
  mirror: false,
  showOverlay: true,
  motionEnabled: false,
  silhouetteMode: false,
  backShade: true,
  follow: true,
  splitMode: 1,
  videoDelayMs: 0,
  videoOpacity: 1,
  skeletonOpacity: 1,
  skeletonScale: 1,
  hideSlotHeaders: false,
  assignMode: false,
};

const DEFAULT_SONG_STATE: SongViewState = {
  firstSlot: "",
  slotChoices: ["", "", ""],
  focusMemberId: null,
};

function clamp(v: number, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function loadViewerPreferences(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): ViewerPreferences {
  try {
    const raw = storage?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VIEWER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<ViewerPreferences> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_VIEWER_PREFERENCES };
    const d = DEFAULT_VIEWER_PREFERENCES;
    return {
      mirror: typeof parsed.mirror === "boolean" ? parsed.mirror : d.mirror,
      showOverlay: typeof parsed.showOverlay === "boolean" ? parsed.showOverlay : d.showOverlay,
      motionEnabled: typeof parsed.motionEnabled === "boolean" ? parsed.motionEnabled : d.motionEnabled,
      silhouetteMode: typeof parsed.silhouetteMode === "boolean" ? parsed.silhouetteMode : d.silhouetteMode,
      backShade: typeof parsed.backShade === "boolean" ? parsed.backShade : d.backShade,
      follow: typeof parsed.follow === "boolean" ? parsed.follow : d.follow,
      splitMode: parsed.splitMode === 2 ? 2 : parsed.splitMode === 4 ? 4 : 1,
      videoDelayMs: clamp(parsed.videoDelayMs as number, 0, 500, d.videoDelayMs),
      videoOpacity: clamp(parsed.videoOpacity as number, 0, 1, d.videoOpacity),
      skeletonOpacity: clamp(parsed.skeletonOpacity as number, 0, 1, d.skeletonOpacity),
      skeletonScale: clamp(parsed.skeletonScale as number, 0.4, 3, d.skeletonScale),
      hideSlotHeaders: typeof parsed.hideSlotHeaders === "boolean" ? parsed.hideSlotHeaders : d.hideSlotHeaders,
      assignMode: typeof parsed.assignMode === "boolean" ? parsed.assignMode : d.assignMode,
    };
  } catch {
    return { ...DEFAULT_VIEWER_PREFERENCES };
  }
}

export function saveViewerPreferences(
  prefs: ViewerPreferences,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
  }
}

export function loadLastSongId(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): string | null {
  try {
    const raw = storage?.getItem(LAST_SONG_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveLastSongId(
  songId: string,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(LAST_SONG_STORAGE_KEY, songId);
  } catch {
  }
}

export function loadSongViewState(
  songId: string,
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): SongViewState {
  try {
    const raw = storage?.getItem(`${SONG_STATE_PREFIX}${songId}`);
    if (!raw) return { ...DEFAULT_SONG_STATE, slotChoices: ["", "", ""] };
    const parsed = JSON.parse(raw) as Partial<SongViewState> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_SONG_STATE, slotChoices: ["", "", ""] };
    const sc = Array.isArray(parsed.slotChoices) ? parsed.slotChoices : [];
    return {
      firstSlot: typeof parsed.firstSlot === "string" ? parsed.firstSlot : "",
      slotChoices: [
        typeof sc[0] === "string" ? sc[0] : "",
        typeof sc[1] === "string" ? sc[1] : "",
        typeof sc[2] === "string" ? sc[2] : "",
      ],
      focusMemberId: typeof parsed.focusMemberId === "string" && parsed.focusMemberId ? parsed.focusMemberId : null,
    };
  } catch {
    return { ...DEFAULT_SONG_STATE, slotChoices: ["", "", ""] };
  }
}

export function saveSongViewState(
  songId: string,
  state: SongViewState,
  storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
  try {
    storage?.setItem(`${SONG_STATE_PREFIX}${songId}`, JSON.stringify(state));
  } catch {
  }
}
