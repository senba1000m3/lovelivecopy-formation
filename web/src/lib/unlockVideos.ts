import sealed from "./lockedVideos.json";
import type { SongManifestEntry } from "./songLoader";

const UNLOCKED_URLS_KEY = "formation:unlockedUrls:v1";

export function applyUnlockedUrls(
  songs: SongManifestEntry[],
  urls: Record<string, string>,
): SongManifestEntry[] {
  if (!urls || Object.keys(urls).length === 0) return songs;
  return songs.map(song => ({
    ...song,
    videos: song.videos?.map(v => {
      if (!urls[v.id]) return v;
      if (v.cloudCopy) return { ...v, mediaUrl: urls[v.id] };
      return v.locked ? { ...v, locked: false, mediaUrl: urls[v.id] } : v;
    }),
  }));
}

export function relockVideos(songs: SongManifestEntry[]): SongManifestEntry[] {
  saveUnlockedUrls({});
  return songs.map(song => ({
    ...song,
    videos: song.videos?.map(v => {
      if (v.cloudCopy) return { ...v, mediaUrl: undefined };
      return v.locked === false ? { ...v, locked: true, mediaUrl: undefined } : v;
    }),
  }));
}

export function loadSavedUnlockedUrls(): Record<string, string> {
  try {
    const raw = localStorage.getItem(UNLOCKED_URLS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveUnlockedUrls(urls: Record<string, string>) {
  try {
    localStorage.setItem(UNLOCKED_URLS_KEY, JSON.stringify(urls));
  } catch {
  }
}

export async function unlockVideos(songs: SongManifestEntry[], password: string) {
  const bytes = Uint8Array.from(atob(sealed), char => char.charCodeAt(0));
  const input = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.trim()), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: bytes.slice(0, 16), iterations: 600000, hash: "SHA-256" },
    input, { name: "AES-GCM", length: 256 }, false, ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  const urls: Record<string, string> = JSON.parse(new TextDecoder().decode(plain));
  saveUnlockedUrls(urls);
  return applyUnlockedUrls(songs, urls);
}
