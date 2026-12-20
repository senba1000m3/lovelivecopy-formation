import sealed from "./lockedVideos.json";
import type { SongManifestEntry } from "./songLoader";

export async function unlockVideos(songs: SongManifestEntry[], password: string) {
  const bytes = Uint8Array.from(atob(sealed), char => char.charCodeAt(0));
  const input = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.trim()), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: bytes.slice(0, 16), iterations: 600000, hash: "SHA-256" },
    input, { name: "AES-GCM", length: 256 }, false, ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  const urls: Record<string, string> = JSON.parse(new TextDecoder().decode(plain));
  return songs.map(song => ({
    ...song,
    videos: song.videos?.map(v => v.locked && urls[v.id] ? { ...v, locked: false, mediaUrl: urls[v.id] } : v),
  }));
}
