import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormationDocument } from "@shared/schema/formation.ts";
import { createDemoFormationDocument } from "../lib/demoFormation";
import { applyTrackAssignment, debounceOcclusion } from "../lib/formationLookup";
import { loadLastSongId, saveLastSongId } from "../lib/preferences";
import { applyUnlockedUrls, loadSavedUnlockedUrls } from "../lib/unlockVideos";
import {
  expandCompactSong,
  readSongIdFromUrl,
  songPath,
  fetchManifest,
  resolvePracticeVideos,
  fetchSong,
  isCompactSong,
  type SongManifestEntry,
} from "../lib/songLoader";

export type VideoSource =
  | { kind: "none" }
  | { kind: "youtube"; id: string; flipped?: boolean }
  | { kind: "file"; url: string };

export type DocumentOrigin = "song" | "local" | "demo";

interface SourceCallbacks {
  onDocumentReplaced: (kind: "song" | "json" | "demo") => void;
  onVideoReplaced: () => void;
}

function isFormationDocument(value: unknown): value is FormationDocument {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<FormationDocument>;
  return (
    Array.isArray(v.frames) &&
    typeof v.stage === "object" &&
    v.stage !== null &&
    typeof v.video === "object" &&
    v.video !== null
  );
}

export function useFormationSource(callbacks: SourceCallbacks) {
  const [doc, setDoc] = useState<FormationDocument>(() => createDemoFormationDocument());
  const [origin, setOrigin] = useState<DocumentOrigin>("demo");
  const [songs, setSongs] = useState<SongManifestEntry[]>([]);
  const [song, setSong] = useState<SongManifestEntry | null>(null);
  const [pendingSongId, setPendingSongId] = useState<string | null>(null);
  const [videoSource, setVideoSource] = useState<VideoSource>({ kind: "none" });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const blobUrlRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);

  const releaseBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  const selectSong = useCallback(
    async (entry: SongManifestEntry, replace = false) => {
      const token = ++loadTokenRef.current;
      setLoading(true);
      setPendingSongId(entry.id);
      setLoadError(null);
      try {
        const [documentData, resolved] = await Promise.all([fetchSong(entry), resolvePracticeVideos(entry)]);
        const loaded = debounceOcclusion(documentData);
        if (token !== loadTokenRef.current) return;
        releaseBlob();
        setDoc(loaded);
        setOrigin("song");
        setSong(resolved);
        saveLastSongId(entry.id);
        const path = songPath(entry.id);
        if (window.location.pathname !== path || window.location.hash || window.location.search) {
          window.history[replace ? "replaceState" : "pushState"](null, "", path);
        }
        document.title = `${entry.title} / ${entry.artist} | Formation Studio`;
        const main = resolved.videos?.[0];
        const url = main?.mediaUrl ?? main?.localUrl;
        setVideoSource(url ? { kind: "file", url } : {
          kind: "youtube", id: entry.youtubeId, flipped: main?.flipped,
        });
        callbacksRef.current.onDocumentReplaced("song");
      } catch (err) {
        if (token === loadTokenRef.current) {
          setLoadError(
            `Could not load "${entry.title}"${err instanceof Error ? ` (${err.message})` : ""}. Check the connection and pick the song again.`,
          );
        }
      } finally {
        if (token === loadTokenRef.current) {
          setLoading(false);
          setPendingSongId(null);
        }
      }
    },
    [releaseBlob],
  );

  useEffect(() => {
    let cancelled = false;
    fetchManifest()
      .then((rawManifest) => {
        if (cancelled) return;
        const manifest = applyUnlockedUrls(rawManifest, loadSavedUnlockedUrls());
        setSongs(manifest);
        if (manifest.length > 0) {
          const urlId = readSongIdFromUrl(window.location);
          const lastId = loadLastSongId();
          const initial =
            (urlId && manifest.find((s) => s.id === urlId)) ||
            (lastId && manifest.find((s) => s.id === lastId)) ||
            manifest[0];
          void selectSong(initial, true);
        } else {
          setLoading(false);
          callbacksRef.current.onDocumentReplaced("demo");
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        callbacksRef.current.onDocumentReplaced("demo");
      });
    return () => {
      cancelled = true;
      releaseBlob();
    };
  }, [releaseBlob, selectSong]);

  useEffect(() => {
    const navigate = () => {
      const id = readSongIdFromUrl(window.location);
      const entry = songs.find(song => song.id === id);
      if (entry) void selectSong(entry, true);
    };
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, [songs, selectSong]);

  const pickVideoFile = useCallback(
    (file: File) => {
      releaseBlob();
      const url = URL.createObjectURL(file);
      blobUrlRef.current = url;
      setVideoSource({ kind: "file", url });
      setLoadError(null);
      callbacksRef.current.onVideoReplaced();
    },
    [releaseBlob],
  );

  const pickJsonFile = useCallback(async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const next = isCompactSong(parsed)
        ? expandCompactSong(parsed)
        : isFormationDocument(parsed)
          ? parsed
          : null;
      if (!next) {
        setLoadError("Invalid formation JSON: missing frames, stage, or video metadata.");
        return;
      }
      loadTokenRef.current++;
      setPendingSongId(null);
      setLoading(false);
      setDoc(debounceOcclusion(next));
      setOrigin("local");
      setSong(null);
      setLoadError(null);
      callbacksRef.current.onDocumentReplaced("json");
    } catch {
      setLoadError("Could not parse formation JSON file.");
    }
  }, []);

  const resetDemo = useCallback(() => {
    loadTokenRef.current++;
    setPendingSongId(null);
    releaseBlob();
    setVideoSource({ kind: "none" });
    setDoc(createDemoFormationDocument());
    setOrigin("demo");
    setSong(null);
    setLoading(false);
    setLoadError(null);
    callbacksRef.current.onDocumentReplaced("demo");
  }, [releaseBlob]);

  const downloadJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const baseName = doc.video.filename ? doc.video.filename.replace(/\.[^.]+$/, "") : "formation";
    a.href = url;
    a.download = `${baseName}.formation.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [doc]);

  const assignTrack = useCallback((trackId: number, memberId: string | null) => {
    setDoc((prev) => applyTrackAssignment(prev, trackId, memberId));
  }, []);

  const pendingSong = useMemo(() => songs.find((s) => s.id === pendingSongId) ?? null, [pendingSongId, songs]);

  return {
    doc,
    origin,
    songs,
    song,
    pendingSong,
    videoSource,
    loading,
    loadError,
    setLoadError,
    selectSong,
    setSongs,
    pickVideoFile,
    pickJsonFile,
    resetDemo,
    downloadJson,
    assignTrack,
  };
}
