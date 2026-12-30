import { relockVideos, unlockVideos } from "./lib/unlockVideos";
import {
  loadSongViewState,
  loadViewerPreferences,
  saveSongViewState,
  saveViewerPreferences,
} from "./lib/preferences";
import { AddVideo } from "./components/AddVideo";
import { SyncTest } from "./components/SyncTest";
import { Lock, LockOpen, ExternalLink, Columns2, Eye, EyeOff, FlipHorizontal2, Focus, Grid2x2, Maximize2, Minimize2, Pause, Play, SlidersHorizontal, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import { buildCropPath } from "./lib/cropPath";
import { AppHeader } from "./components/AppHeader";
import { FocusChips } from "./components/FocusChips";
import { MemberFollowPanel } from "./components/MemberFollowPanel";
import { SidePanel } from "./components/SidePanel";
import { SkeletonStage } from "./components/SkeletonStage";
import { Stage3D } from "./components/Stage3D";
import { StageRadar } from "./components/StageRadar";
import { SyncedAltVideo } from "./components/SyncedAltVideo";
import { TrackAssignBar } from "./components/TrackAssignBar";
import { TransportBar } from "./components/TransportBar";
import { VideoStage } from "./components/VideoStage";
import { useFormationSource } from "./hooks/useFormationSource";
import { usePlayback } from "./hooks/usePlayback";
import { useTrackingFile } from "./hooks/useTrackingFile";
import { type SongVideoSource, videoClipTime } from "./lib/songLoader";
import { isPlayerErrorMessage, type VideoClock } from "./lib/videoClock";
import {
  IKIZULIVE_ROSTER,
  collectTrackIds,
  collectTrailsByTrack,
  computeStageYBounds,
  interpolateDancersAtTime,
} from "./lib/formationLookup";

type ReferenceSkeletonProps = Omit<ComponentProps<typeof SkeletonStage>, "doc" | "dancers" | "followPath"> & {
  source: SongVideoSource;
  follow: boolean;
  liveTime?: number;
};

function ReferenceSkeletonStage({ source, follow, timeSec, liveTime, ...props }: ReferenceSkeletonProps) {
  const { doc, failed } = useTrackingFile(source.trackingFile);
  const clip = videoClipTime(source, timeSec);
  const time = liveTime ?? clip.seconds;
  const dancers = useMemo(() => doc ? interpolateDancersAtTime(doc, time) : [], [doc, time]);
  const path = useMemo(() => doc && follow && props.focusMemberId
    ? buildCropPath(doc, props.focusMemberId) : null, [doc, follow, props.focusMemberId]);
  if (!doc) {
    return <span className="text-xs text-soft">{failed ? "追跡データを読み込めません" : "追跡データを読み込み中…"}</span>;
  }
  if (!clip.active) {
    return <span className="text-xs text-soft">{clip.wait ? `映像開始まであと${clip.wait}秒` : "映像は終了しました"}</span>;
  }
  return <SkeletonStage {...props} doc={doc} dancers={dancers} timeSec={time} followPath={path} />;
}

function describeTitle(
  songTitle: string | null,
  artist: string | null,
  fallbackTitle: string,
): { title: string; subtitle: string } {
  if (!songTitle) return { title: fallbackTitle, subtitle: "" };
  const match = /^「(.+)」(.*)$/.exec(songTitle);
  if (!match) return { title: songTitle, subtitle: artist ?? "" };
  return { title: match[1], subtitle: [artist, match[2]].filter(Boolean).join(" ") };
}

export function App() {
  const initialPrefs = useMemo(() => loadViewerPreferences(), []);
  const [mirror, setMirror] = useState(initialPrefs.mirror);
  const [showOverlay, setShowOverlay] = useState(initialPrefs.showOverlay);
  const [motionEnabled, setMotionEnabled] = useState(initialPrefs.motionEnabled);
  const [silhouetteMode, setSilhouetteMode] = useState(initialPrefs.silhouetteMode);
  const [backShade, setBackShade] = useState(initialPrefs.backShade);
  const [focusMemberId, setFocusMemberId] = useState<string | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [follow, setFollow] = useState(initialPrefs.follow);
  const [splitMode, setSplitMode] = useState<1 | 2 | 4>(() => {
    const p = new URLSearchParams(window.location.search).get("split");
    return p === "2" ? 2 : p === "4" ? 4 : p === "1" ? 1 : initialPrefs.splitMode;
  });
  const [videoDelayMs, setVideoDelayMs] = useState(initialPrefs.videoDelayMs);
  const [videoOpacity, setVideoOpacity] = useState(initialPrefs.videoOpacity);
  const [skeletonOpacity, setSkeletonOpacity] = useState(initialPrefs.skeletonOpacity);
  const [skeletonScale, setSkeletonScale] = useState(initialPrefs.skeletonScale);
  const hasUrlSlots = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.has("slot") || params.has("slot2") || params.has("slot3") || params.has("slot4");
  }, []);
  const appliedUrlSlotsRef = useRef(false);
  const [restoredSongId, setRestoredSongId] = useState<string | null>(null);
  const [firstSlot, setSlot1Choice] = useState<string>(
    () => new URLSearchParams(window.location.search).get("slot") ?? "",
  );
  const [slotChoices, setSlotChoices] = useState<[string, string, string]>(() => {
    const params = new URLSearchParams(window.location.search);
    return [params.get("slot2") ?? "", params.get("slot3") ?? "", params.get("slot4") ?? ""];
  });
  const referenceClock = useRef<{ id: string; clock: Pick<VideoClock, "now"> } | null>(null);
  const [hideSlotHeaders, setHideSlotHeaders] = useState(initialPrefs.hideSlotHeaders);
  const [assignMode, setAssignMode] = useState(initialPrefs.assignMode);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const borderless = hideSlotHeaders;
  const [slidersOpen, setSlidersOpen] = useState(false);
  const [testingSync, setTestingSync] = useState(false);
  const slidersRef = useRef<HTMLDivElement | null>(null);
  const isPopout = useMemo(() => new URLSearchParams(window.location.search).get("popout") === "1", []);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);

  const playerColumnRef = useRef<HTMLDivElement | null>(null);
  const [firstViewport, setFirstViewport] = useState<HTMLDivElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const replacedRef = useRef<(kind: "song" | "json" | "demo") => void>(() => {});
  const videoReplacedRef = useRef<() => void>(() => {});

  const source = useFormationSource({
    onDocumentReplaced: (kind) => replacedRef.current(kind),
    onVideoReplaced: () => videoReplacedRef.current(),
  });
  const { doc } = source;

  const activeSongMeta = source.loading ? (source.pendingSong ?? source.song) : source.song;
  const docDuration = useMemo(() => {
    const lastFrameT = doc.frames.length > 0 ? doc.frames[doc.frames.length - 1].t : 0;
    const rawDur = Math.max(doc.video.duration_sec || 0, lastFrameT);
    return activeSongMeta?.trimEndSec ? Math.min(rawDur, activeSongMeta.trimEndSec) : rawDur;
  }, [doc.frames, doc.video.duration_sec, activeSongMeta?.trimEndSec]);

  const playback = usePlayback(doc.audio, docDuration, source.loading, activeSongMeta?.trimEndSec);
  const { currentTime, resetSource, clearLoop, clockRef } = playback;

  const activeSongId = source.song?.id ?? null;
  const rosterRef = useRef(doc.roster);
  rosterRef.current = doc.roster;

  useEffect(() => {
    if (isPopout) return;
    saveViewerPreferences({
      mirror,
      showOverlay,
      motionEnabled,
      silhouetteMode,
      backShade,
      follow,
      splitMode,
      videoDelayMs,
      videoOpacity,
      skeletonOpacity,
      skeletonScale,
      hideSlotHeaders,
      assignMode,
    });
  }, [
    isPopout,
    mirror,
    showOverlay,
    motionEnabled,
    silhouetteMode,
    backShade,
    follow,
    splitMode,
    videoDelayMs,
    videoOpacity,
    skeletonOpacity,
    skeletonScale,
    hideSlotHeaders,
    assignMode,
  ]);

  useEffect(() => {
    if (!activeSongId) {
      setRestoredSongId(null);
      return;
    }
    if (isPopout) return;
    if (hasUrlSlots && !appliedUrlSlotsRef.current) {
      appliedUrlSlotsRef.current = true;
      setRestoredSongId(activeSongId);
      return;
    }
    const saved = loadSongViewState(activeSongId);
    setSlot1Choice(saved.firstSlot);
    setSlotChoices(saved.slotChoices);
    setFocusMemberId(
      saved.focusMemberId && rosterRef.current.some((m) => m.id === saved.focusMemberId)
        ? saved.focusMemberId
        : null,
    );
    setRestoredSongId(activeSongId);
  }, [activeSongId, hasUrlSlots, isPopout]);

  useEffect(() => {
    if (isPopout || !activeSongId || restoredSongId !== activeSongId) return;
    saveSongViewState(activeSongId, { firstSlot, slotChoices, focusMemberId });
  }, [isPopout, activeSongId, restoredSongId, firstSlot, slotChoices, focusMemberId]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!slidersOpen) return;
    const onDown = (e: PointerEvent) => {
      if (slidersRef.current && !slidersRef.current.contains(e.target as Node)) {
        setSlidersOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [slidersOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (testingSync) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return;
      if (tag === "INPUT" && (target as HTMLInputElement).type !== "range") return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 1 : 5;
      const delta = e.key === "ArrowRight" ? step : -step;
      const next = Math.max(0, Math.min(playback.duration || 0, playback.getTime() + delta));
      playback.seek(next);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [playback, testingSync]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("formation-studio-sync");
    syncChannelRef.current = ch;
    if (isPopout && !playback.muted) {
      playback.toggleMute();
    }
    ch.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as
        | {
            type: "state";
            time: number;
            playing: boolean;
            rate: number;
            mirror: boolean;
            showOverlay: boolean;
            motionEnabled: boolean;
            silhouetteMode?: boolean;
            backShade?: boolean;
            follow: boolean;
            focusMemberId: string | null;
            videoDelayMs: number;
            videoOpacity: number;
            skeletonOpacity: number;
            skeletonScale: number;
          }
        | { type: "cmd"; action: "togglePlay" }
        | { type: "cmd"; action: "seek"; time: number };
      if (!msg) return;
      if (isPopout && msg.type === "state") {
        if (Math.abs(playback.getTime() - msg.time) > 0.35) playback.seek(msg.time);
        if (msg.playing !== playback.isPlaying) playback.togglePlay();
        if (msg.rate !== playback.playbackRate) playback.setPlaybackRate(msg.rate);
        setMirror(msg.mirror);
        setShowOverlay(msg.showOverlay);
        setMotionEnabled(msg.motionEnabled);
        if (typeof msg.silhouetteMode === "boolean") setSilhouetteMode(msg.silhouetteMode);
        if (typeof msg.backShade === "boolean") setBackShade(msg.backShade);
        setFollow(msg.follow);
        setFocusMemberId(msg.focusMemberId);
        setVideoDelayMs(msg.videoDelayMs ?? 0);
        setVideoOpacity(msg.videoOpacity);
        setSkeletonOpacity(msg.skeletonOpacity ?? 1);
        setSkeletonScale(msg.skeletonScale);
      } else if (!isPopout && msg.type === "cmd") {
        if (msg.action === "togglePlay") playback.togglePlay();
        else if (msg.action === "seek") playback.seek(msg.time);
      }
    };
    return () => {
      ch.close();
      syncChannelRef.current = null;
    };
  }, [isPopout, playback]);

  useEffect(() => {
    if (isPopout || !syncChannelRef.current) return;
    syncChannelRef.current.postMessage({
      type: "state",
      time: currentTime,
      playing: playback.isPlaying,
      rate: playback.playbackRate,
      mirror,
      showOverlay,
      motionEnabled,
      silhouetteMode,
      backShade,
      follow,
      focusMemberId,
      videoDelayMs,
      videoOpacity,
      skeletonOpacity,
      skeletonScale,
    });
  }, [
    isPopout,
    Math.floor(currentTime * 4),
    playback.isPlaying,
    playback.playbackRate,
    mirror,
    showOverlay,
    motionEnabled,
    silhouetteMode,
    backShade,
    follow,
    focusMemberId,
    videoDelayMs,
    videoOpacity,
    skeletonOpacity,
    skeletonScale,
  ]);

  const openPopoutWindow = (slot?: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("popout", "1");
    url.searchParams.set("split", slot ? "1" : String(splitMode));
    url.searchParams.set("slot", slot ?? slot1Choice);
    url.searchParams.delete("tracking");
    if (!slot) slotChoices.forEach((value, idx) => url.searchParams.set(`slot${idx + 2}`, value));
    window.open(url.toString(), `formation_popout_${slot ?? "multi"}`, "width=1280,height=720");
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (playerColumnRef.current) {
      void playerColumnRef.current.requestFullscreen().catch(() => {});
    }
  };

  const formatSec = (s: number) => {
    const clamped = Math.max(0, Math.floor(s));
    const m = Math.floor(clamped / 60);
    const sec = clamped % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  replacedRef.current = (kind) => {
    clearLoop();
    setSelectedTrackId(null);
    if (kind !== "song") setFocusMemberId(null);
    if (kind === "song") resetSource(false);
    else if (kind === "demo") resetSource(true);
    else if (!clockRef.current) resetSource(false);
  };
  videoReplacedRef.current = () => {
    resetSource(false);
    clearLoop();
  };

  const roster = useMemo(
    () => (doc.roster && doc.roster.length > 0 ? doc.roster : IKIZULIVE_ROSTER),
    [doc.roster],
  );
  const memberById = useMemo(() => new Map(roster.map((m) => [m.id, m])), [roster]);
  const focusCamPath = useMemo(
    () => (focusMemberId ? buildCropPath(doc, focusMemberId) : null),
    [doc, focusMemberId],
  );
  const camPath = follow ? focusCamPath : null;
  const stageBounds = useMemo(() => computeStageYBounds(doc), [doc]);
  const trackIds = useMemo(() => collectTrackIds(doc), [doc]);
  const delayMs = source.videoSource.kind === "none" ? 0 : videoDelayMs;
  const visualTime = Math.max(0, currentTime - (playback.isPlaying ? delayMs * playback.playbackRate / 1000 : 0));
  const dancers = useMemo(() => interpolateDancersAtTime(doc, visualTime), [doc, visualTime]);
  const trailsByTrack = useMemo(() => collectTrailsByTrack(doc, visualTime, 1.5), [doc, visualTime]);

  const headerSong = source.loading ? (source.pendingSong ?? source.song) : source.song;
  const { title, subtitle } = describeTitle(
    headerSong?.title ?? null,
    headerSong?.artist ?? null,
    source.loading
      ? "Loading song"
      : source.origin === "demo"
        ? "Synthetic 10-member demo"
        : doc.video.title || "Local project",
  );
  const togglePlay = source.loading ? () => {} : playback.togglePlay;
  const syncTestButton = (
    <button type="button" className="btn btn-secondary text-xs" onClick={() => {
      if (playback.isPlaying) togglePlay();
      setSlidersOpen(false);
      setTestingSync(true);
    }}>同期テスト</button>
  );


  const onFile = (handler: (file: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) handler(file);
  };

  const toggleFocus = (id: string) => setFocusMemberId((prev) => (prev === id ? null : id));
  const handlePickDancerInVideo = (trackId: number | null) => {
    if (assignMode) setSelectedTrackId(trackId);
    if (trackId === null) {
      setFocusMemberId(null);
      return;
    }
    const hit = dancers.find((d) => d.track_id === trackId);
    const mid = hit?.member_id ?? doc.track_member_map[String(trackId)] ?? null;
    if (mid) {
      setFocusMemberId((prev) => (prev === mid ? null : mid));
      setFollow(true);
    }
  };
  const onSelectDancer = assignMode ? setSelectedTrackId : handlePickDancerInVideo;
  const lockDialog = useRef<HTMLDialogElement>(null);
  const lockTarget = useRef<{ idx: 0 | 1 | 2 | null; id: string } | null>(null);
  const [unlockError, setUnlockError] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const lockedVideos = source.songs.find(song => song.id === headerSong?.id)?.videos?.filter(v => v.locked) ?? [];
  const addDialog = useRef<HTMLDialogElement>(null);
  const addTarget = useRef<0 | 1 | 2 | null>(null);
  const storageKey = `formation:extra:${headerSong?.id}`;
  const [revision, refreshVideos] = useState(0);
  const savedVideos = useMemo<SongVideoSource[]>(() => {
    try {
      const items = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(items) ? items.filter(v => v?.id && !headerSong?.videos?.some(s => s.id === v.id)) : [];
    } catch { return []; }
  }, [storageKey, revision, headerSong]);
  const originalVideos = headerSong?.videos ?? (headerSong ? [{
    id: headerSong.youtubeId, youtubeId: headerSong.youtubeId, label: "定点カメラ"
  } as SongVideoSource] : []);
  const songVideos = [...originalVideos, ...savedVideos].filter(v => !v.locked && !lockedVideos.some(item => item.id === v.id));
  const findVideo = (id: string) => songVideos.find(v => v.id === id);
  const separateTracking = Boolean(headerSong?.trackingSourceId);
  const useLiveClock = separateTracking && (source.videoSource.kind === "youtube" ||
    (source.videoSource.kind === "file" && songVideos[0]?.localUrl === source.videoSource.url));
  const defaultView = useLiveClock ? "skeleton" : "main";
  const trackedAlternates = songVideos.slice(1).filter(v => v.trackingFile);
  const skeletonSource = (choice: string) => trackedAlternates.find(v => choice === `skeleton:${v.id}`);
  const resolveSkeleton = (choice: string) => {
    if (choice === "skeleton" || choice.startsWith("skeleton:")) {
      return skeletonSource(choice) ? choice : "skeleton";
    }
    return null;
  };
  const slot1Choice = resolveSkeleton(firstSlot) ?? (
    ["main", "3d", "radar"].includes(firstSlot) || findVideo(firstSlot) ? firstSlot : defaultView
  );
  const startSec = source.song?.trimStartSec ?? 0;
  // Keep the overlay on the original YouTube frame. Independent views use visualTime.
  const youtubeMain = source.videoSource.kind === "youtube";
  const videoLabel = (video: SongVideoSource) => {
    const type = video.mediaUrl ? "クラウド" : video.localUrl ? "MP4" : video.youtubeId ? "YouTube" : "";
    return type ? `${video.label} · ${type}` : video.label;
  };
  const mainTime = youtubeMain ? currentTime : visualTime;
  const mainDancers = useMemo(
    () => slot1Choice === "main" && mainTime !== visualTime ? interpolateDancersAtTime(doc, mainTime) : dancers,
    [slot1Choice, mainTime, visualTime, doc, dancers],
  );
  const renderSkeleton = (choice: string) => {
    const props = {
      memberById, focusMemberId, selectedTrackId, mirror, motionEnabled, skeletonOpacity, skeletonScale, silhouetteMode, backShade,
      onSelectTrack: handlePickDancerInVideo,
    };
    const video = skeletonSource(choice);
    if (!video) {
      return <SkeletonStage {...props} doc={doc} dancers={dancers} timeSec={visualTime}
        followPath={follow ? focusCamPath : null} />;
    }
    const live = referenceClock.current;
    return (
      <ReferenceSkeletonStage
        key={video.id}
        {...props}
        source={video}
        follow={follow}
        timeSec={visualTime + startSec}
        liveTime={playback.isPlaying && live?.id === video.id ? live.clock.now() : undefined}
      />
    );
  };
  const renderSlotOptions = (isSlot1: boolean) => {
    const trackedVideos = isSlot1
      ? trackedAlternates
      : songVideos.filter((v, i) => (i === 0 && !separateTracking) || Boolean(v.trackingFile));
    const plainVideos = songVideos.filter((v, i) => (i > 0 || separateTracking) && !v.trackingFile && (!v.bilibiliId || v.localUrl));
    const independentVideos = songVideos.filter(v => v.bilibiliId && !v.localUrl);
    return (
      <>
        {(trackedVideos.length > 0 || (isSlot1 && !useLiveClock)) && <optgroup label="追跡あり">
          {isSlot1 && !useLiveClock && <option value="main">{separateTracking ? "ローカル映像" : songVideos[0] ? videoLabel(songVideos[0]) : "定点カメラ"}</option>}
          {trackedVideos.map((v) => (
            <option key={v.id} value={v.id}>{videoLabel(v)}</option>
          ))}
        </optgroup>}
        {plainVideos.length > 0 && (
          <optgroup label="通常映像">
            {plainVideos.map((v) => (
              <option key={v.id} value={isSlot1 && useLiveClock && v === songVideos[0] ? "main" : v.id}>{videoLabel(v)}</option>
            ))}
          </optgroup>
        )}
        {independentVideos.length > 0 && (
          <optgroup label="Bilibili（拡張機能で同期）">
            {independentVideos.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
          </optgroup>
        )}
        {lockedVideos.length > 0 && (
          <optgroup label="パスワード保護">
            {lockedVideos.map(v => <option key={v.id} value={`locked:${v.id}`}>🔒 {v.label}</option>)}
          </optgroup>
        )}
        <optgroup label="ステージ表示">
          <option value="radar">2D フォーメーション</option>
          <option value="3d">3D ステージ</option>
          <option value="skeleton">{trackedAlternates.length ? `骨格のみ（${songVideos[0].label}）` : separateTracking ? "骨格のみ（定点）" : "骨格のみ"}</option>
          {trackedAlternates.map(v => (
            <option key={v.id} value={`skeleton:${v.id}`}>骨格のみ（{v.label}）</option>
          ))}
        </optgroup>
        {headerSong && !isPopout && <option value="add-video">＋ 映像を追加</option>}
      </>
    );
  };
  const resolveSlot = (idx: 0 | 1 | 2): string => {
    const chosen = slotChoices[idx];
    const skeleton = resolveSkeleton(chosen);
    if (skeleton) return skeleton;
    if (chosen === "radar" || chosen === "3d") return chosen;
    if (chosen && findVideo(chosen)) return chosen;
    // Only start another YouTube player when the user explicitly selects it.
    const direct = songVideos.slice(1).filter(v =>
      (v.localUrl || v.mediaUrl) && v.id !== slot1Choice && !slotChoices.includes(v.id));
    const defaults = [
      ...(slot1Choice === "skeleton" && songVideos[0] && !youtubeMain ? [songVideos[0].id] : []),
      ...direct.map(v => v.id),
      "skeleton", "radar", "3d",
    ].filter(id => id !== slot1Choice && !slotChoices.includes(id));
    const emptyIndex = slotChoices.slice(0, idx).filter(id => !id).length;
    return defaults[emptyIndex] ?? "radar";
  };
  const setSlot = (idx: 0 | 1 | 2, value: string) => {
    setSlotChoices((prev) => {
      const next: [string, string, string] = [...prev];
      next[idx] = value;
      return next;
    });
  };
  const chooseView = (idx: 0 | 1 | 2 | null, value: string) => {
    if (value.startsWith("locked:")) {
      lockTarget.current = { idx, id: value.slice(7) };
      setUnlockError("");
      lockDialog.current?.showModal();
    } else if (value === "add-video") {
      addTarget.current = idx;
      addDialog.current?.showModal();
    } else if (idx === null) {
      setSlot1Choice(value);
    } else {
      setSlot(idx, value);
    }
  };
  const renderViewSelector = (idx: 0 | 1 | 2 | null, choice: string) => {
    const cloud = originalVideos.filter(v => v.cloudCopy && !v.localUrl);
    const locked = lockedVideos.length > 0 || cloud.some(v => !v.mediaUrl);
    const protectedSong = locked || cloud.length > 0 || originalVideos.some(v => v.locked === false);
    const action = locked ? "映像のロックを解除" : "映像を再ロック";
    const Icon = locked ? Lock : LockOpen;
    return (
      <div className="flex min-w-0 items-center gap-1">
        {protectedSong && (
          <button type="button" className="shrink-0 rounded p-1 text-soft hover:bg-surface hover:text-fg"
            aria-label={action} title={action} disabled={source.loading}
            onClick={() => {
              if (locked) {
                chooseView(idx, `locked:${lockedVideos[0]?.id ?? ""}`);
                return;
              }
              const songs = relockVideos(source.songs);
              const entry = songs.find(song => song.id === headerSong?.id);
              if (entry) {
                source.setSongs(songs);
                void source.selectSong(entry, true);
              }
            }}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        <select value={choice} onChange={e => chooseView(idx, e.target.value)}
          aria-label={`画面 ${idx === null ? 1 : idx + 2} の表示`}
          className="min-w-0 rounded border border-edge bg-surface px-1.5 py-0.5 text-xs text-fg">
          {renderSlotOptions(idx === null)}
        </select>
      </div>
    );
  };
  const renderSlot = (idx: 0 | 1 | 2) => {
    const choice = resolveSlot(idx);
    const matchedVideo = findVideo(choice);
    return (
      <div
        data-slot-box=""
        className={`flex flex-col overflow-hidden bg-surface shell:min-h-0 ${
          borderless ? "min-h-0 rounded-none border-0" : "min-h-[12rem] rounded-lg border border-divider"
        }`}
      >
        {!borderless && (
          <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-divider bg-raised px-2 py-1 text-xs">
            <span className="text-mute">画面 {idx + 2}</span>
            {renderViewSelector(idx, choice)}
          </div>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
          {matchedVideo ? (
            <SyncedAltVideo
              compensate={delayMs > 0}
              key={`${idx}_${matchedVideo.id}`}
              source={matchedVideo}
              referenceClock={referenceClock}
              videoOpacity={videoOpacity}
              tracking={{
                memberById, focusMemberId, selectedTrackId, showOverlay, motionEnabled,
                follow: follow && Boolean(focusMemberId),
                skeletonOpacity,
                skeletonScale,
                silhouetteMode,
                backShade,
                onSelectTrack: handlePickDancerInVideo,
              }}
              currentTime={visualTime + startSec}
              playing={playback.isPlaying}
              rate={playback.playbackRate}
              mirror={mirror}
              onTogglePlay={togglePlay}
            />
          ) : resolveSkeleton(choice) ? (
            renderSkeleton(choice)
          ) : choice === "3d" ? (
            <Stage3D
              doc={doc}
              stageBounds={stageBounds}
              dancers={dancers}
              timeSec={visualTime}
              trailsByTrack={trailsByTrack}
              memberById={memberById}
              focusMemberId={focusMemberId}
              selectedTrackId={selectedTrackId}
              mirror={mirror}
              active={true}
              onSelectTrack={setSelectedTrackId}
              className="h-full"
            />
          ) : (
            <StageRadar
              doc={doc}
              stageBounds={stageBounds}
              dancers={dancers}
              trailsByTrack={trailsByTrack}
              memberById={memberById}
              focusMemberId={focusMemberId}
              selectedTrackId={selectedTrackId}
              mirror={mirror}
              loading={source.loading}
              onSelectTrack={setSelectedTrackId}
              className="h-full"
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-ink text-fg shell:h-[100dvh] shell:overflow-hidden">
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/*"
        onChange={onFile(file => { source.pickVideoFile(file); setSlot1Choice("main"); })}
        className="hidden"
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        onChange={onFile((file) => void source.pickJsonFile(file))}
        className="hidden"
      />

      {!isPopout && (
        <AppHeader
          title={title}
          subtitle={subtitle}
          songs={source.songs}
          songId={headerSong?.id ?? null}
          onSelectSong={(id) => {
            const entry = source.songs.find((s) => s.id === id);
            if (entry) void source.selectSong(entry);
          }}
          onLoadVideo={() => videoInputRef.current?.click()}
          onLoadJson={() => jsonInputRef.current?.click()}
          onDemo={source.resetDemo}
          onDownload={source.downloadJson}
        />
      )}

      {source.loadError && (
        <div role="alert" className="flex max-h-24 flex-wrap items-center justify-between gap-x-3 overflow-y-auto border-b border-line px-4 py-1 text-sm text-fg">
          <span className="min-w-0 py-2">{source.loadError}</span>
          {source.videoSource.kind === "youtube" && isPlayerErrorMessage(source.loadError) && (
            <a
              href={`https://www.youtube.com/watch?v=${source.videoSource.id}&t=${Math.floor(playback.currentTime)}s`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-quiet ml-auto shrink-0 underline"
            >
              Open on YouTube
            </a>
          )}
          <button
            type="button"
            onClick={() => source.setLoadError(null)}
            className="btn btn-quiet shrink-0 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <main
        className={
          isPopout
            ? "flex min-h-0 flex-1 flex-col p-2"
            : "grid grid-cols-1 gap-3 p-3 shell:min-h-0 shell:flex-1 shell:grid-cols-[minmax(0,1fr)_clamp(18rem,30vw,30rem)] shell:gap-4 shell:p-4"
        }
      >
        <div
          ref={playerColumnRef}
          className={`flex flex-col shell:min-h-0 ${isFullscreen ? "relative h-screen w-screen gap-2 bg-black p-2" : isPopout ? "min-h-0 flex-1 gap-2" : "gap-3"}`}
        >
          {testingSync && <SyncTest initialMs={videoDelayMs}
            onApply={setVideoDelayMs} onClose={() => setTestingSync(false)} />}
          <dialog ref={lockDialog} key={headerSong?.id} className="m-auto w-[min(90vw,22rem)] rounded-xl border border-edge bg-surface p-5 text-fg backdrop:bg-black/60"
            aria-label="映像のロック解除" onClose={e => e.currentTarget.querySelector("form")?.reset()}>
            <form className="grid gap-3" onSubmit={async e => {
              e.preventDefault();
              const target = lockTarget.current;
              const dialog = lockDialog.current;
              if (!target || !dialog || unlocking) return;
              setUnlocking(true);
              setUnlockError("");
              try {
                const songs = await unlockVideos(source.songs, String(new FormData(e.currentTarget).get("password")));
                const entry = songs.find(s => s.id === headerSong?.id);
                if (!entry || !dialog.open || dialog !== lockDialog.current) return;
                source.setSongs(songs);
                await source.selectSong(entry, true);
                if (target.id) chooseView(target.idx, target.idx === null && entry.videos?.[0]?.id === target.id ? "main" : target.id);
                dialog.close();
              } catch {
                setUnlockError("パスワードが正しくありません。");
              } finally {
                setUnlocking(false);
              }
            }}>
              <strong>映像のロック解除</strong>
              <input name="password" type="password" aria-label="パスワード" placeholder="パスワード" required autoComplete="off"
                className="min-w-0 rounded border border-edge bg-raised p-2" />
              {unlockError && <span role="alert" className="text-sm">{unlockError}</span>}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn btn-quiet" onClick={() => lockDialog.current?.close()}>キャンセル</button>
                <button disabled={unlocking} className="btn btn-secondary">解除する</button>
              </div>
            </form>
          </dialog>
          {headerSong && !isPopout && <AddVideo key={storageKey} dialog={addDialog}
            song={headerSong.id} videos={songVideos} saved={savedVideos}
            update={(items, selected) => {
              localStorage.setItem(storageKey, JSON.stringify(items));
              refreshVideos(n => n + 1);
              if (selected) chooseView(addTarget.current, selected);
            }} />}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-divider bg-surface px-2.5 py-1.5 text-xs">
            <div className="flex items-center gap-1">
              <span className="mr-1 text-mute">分割</span>
              <button
                type="button"
                aria-pressed={splitMode === 1}
                onClick={() => setSplitMode(1)}
                className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
                title="1画面表示"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />1
              </button>
              <button
                type="button"
                aria-pressed={splitMode === 2}
                onClick={() => setSplitMode(2)}
                className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
                title="2画面で同期再生"
              >
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />2
              </button>
              <button
                type="button"
                aria-pressed={splitMode === 4}
                onClick={() => setSplitMode(4)}
                className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
                title="4画面で同期再生"
              >
                <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />4
              </button>
              <button
                type="button"
                aria-pressed={hideSlotHeaders}
                onClick={() => setHideSlotHeaders((v) => !v)}
                className="btn btn-secondary ml-1 px-2 py-1 text-xs"
                title="各画面のタイトルバーと隙間を非表示にして密着表示"
              >
                枠非表示
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {isFullscreen && syncTestButton}
              {isFullscreen ? (
                <>
                  <label className="flex items-center gap-1.5 text-xs text-soft">
                    <span className="text-mute">映像透明度</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(videoOpacity * 100)}
                      onChange={(e) => setVideoOpacity(Number(e.target.value) / 100)}
                      className="w-20 accent-amber-400"
                      aria-label="映像透明度"
                    />
                    <span className="w-8 font-mono text-[11px] tabular-nums">{Math.round(videoOpacity * 100)}%</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-soft">
                    <span className="text-mute">骨格透明度</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(skeletonOpacity * 100)}
                      onChange={(e) => setSkeletonOpacity(Number(e.target.value) / 100)}
                      className="w-20 accent-amber-400"
                      aria-label="骨格透明度"
                    />
                    <span className="w-8 font-mono text-[11px] tabular-nums">{Math.round(skeletonOpacity * 100)}%</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-soft">
                    <span className="text-mute">骨格太さ</span>
                    <input
                      type="range"
                      min={0.5}
                      max={3}
                      step={0.1}
                      value={skeletonScale}
                      onChange={(e) => setSkeletonScale(Number(e.target.value))}
                      className="w-20 accent-amber-400"
                      aria-label="骨格太さ"
                    />
                    <span className="w-8 font-mono text-[11px] tabular-nums">{skeletonScale.toFixed(1)}x</span>
                  </label>
                </>
              ) : (
                <div ref={slidersRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setSlidersOpen((v) => !v)}
                    aria-expanded={slidersOpen}
                    aria-pressed={slidersOpen}
                    className="btn btn-secondary flex shrink-0 items-center gap-1 px-2 py-1 text-xs"
                    title="映像・骨格・音ズレ補正を調整"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>調整</span>
                  </button>
                  {slidersOpen && (
                    <div className="absolute left-0 top-full z-30 mt-1.5 flex w-64 flex-col gap-2.5 rounded-lg border border-edge bg-surface p-3 shadow-xl">
                      <label className="flex items-center justify-between gap-2 text-xs text-soft">
                        <span className="w-16 shrink-0 text-mute">映像透明度</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={Math.round(videoOpacity * 100)}
                          onChange={(e) => setVideoOpacity(Number(e.target.value) / 100)}
                          className="flex-1 accent-amber-400"
                          aria-label="映像透明度"
                        />
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums">{Math.round(videoOpacity * 100)}%</span>
                      </label>
                      <label className="flex items-center justify-between gap-2 text-xs text-soft">
                        <span className="w-16 shrink-0 text-mute">骨格透明度</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={Math.round(skeletonOpacity * 100)}
                          onChange={(e) => setSkeletonOpacity(Number(e.target.value) / 100)}
                          className="flex-1 accent-amber-400"
                          aria-label="骨格透明度"
                        />
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums">{Math.round(skeletonOpacity * 100)}%</span>
                      </label>
                      <label className="flex items-center justify-between gap-2 text-xs text-soft">
                        <span className="w-16 shrink-0 text-mute">骨格太さ</span>
                        <input
                          type="range"
                          min={0.5}
                          max={3}
                          step={0.1}
                          value={skeletonScale}
                          onChange={(e) => setSkeletonScale(Number(e.target.value))}
                          className="flex-1 accent-amber-400"
                          aria-label="骨格太さ"
                        />
                        <span className="w-9 text-right font-mono text-[11px] tabular-nums">{skeletonScale.toFixed(1)}x</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-soft">
                        <span className="w-16 shrink-0 text-mute">音ズレ補正</span>
                        <input type="range" min={0} max={500} step={10} value={videoDelayMs}
                          aria-label="音ズレ補正" className="min-w-0 flex-1 accent-amber-400"
                          onChange={e => setVideoDelayMs(Number(e.target.value))} />
                        <span className="w-12 text-right font-mono tabular-nums">{videoDelayMs} ms</span>
                      </label>
                      <p className="text-[11px] text-mute">{youtubeMain
                        ? "比較映像・骨格のみ・3Dに適用します。YouTubeの主映像とその上の骨格は補正されません。"
                        : "音が遅れて聞こえるときは、映像と骨格を遅らせます。"}</p>
                      {syncTestButton}
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowOverlay((v) => !v)}
                aria-pressed={showOverlay}
                className="btn btn-secondary flex w-[5.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="骨格オーバーレイ表示"
              >
                {showOverlay ? <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>表示</span>
                <span className="inline-block w-[1.6rem] text-left">{showOverlay ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => setMotionEnabled((v) => !v)}
                aria-pressed={motionEnabled}
                className="btn btn-secondary flex w-[4.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="隠れたメンバーの推定動作を破線で表示"
              >
                <span>推定</span>
                <span className="inline-block w-[1.6rem] text-left">{motionEnabled ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => setSilhouetteMode((v) => !v)}
                aria-pressed={silhouetteMode}
                className="btn btn-secondary flex w-[4.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="全身シルエット輪郭モード"
              >
                <span>輪郭</span>
                <span className="inline-block w-[1.6rem] text-left">{silhouetteMode ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => setBackShade((v) => !v)}
                aria-pressed={backShade}
                className="btn btn-secondary flex w-[4.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="背面を濃い陰影色で表示"
              >
                <span>背面</span>
                <span className="inline-block w-[1.6rem] text-left">{backShade ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => setFollow((v) => !v)}
                aria-pressed={follow}
                className="btn btn-secondary flex w-[5.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="メンバー追従ズーム（Member Cam）"
              >
                <Focus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>追従</span>
                <span className="inline-block w-[1.6rem] text-left">{follow ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => setMirror((v) => !v)}
                aria-pressed={mirror}
                className="btn btn-secondary flex w-[5.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                title="左右反転（ミラー）"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>反転</span>
                <span className="inline-block w-[1.6rem] text-left">{mirror ? "ON" : "OFF"}</span>
              </button>
            </div>
          </div>

          <div
            className={
              splitMode === 1
                ? "flex flex-col shell:min-h-0 shell:flex-1"
                : splitMode === 2
                  ? `grid grid-cols-1 md:grid-cols-2 shell:min-h-0 shell:flex-1 ${borderless ? "gap-0 bg-black" : "gap-2"}`
                  : `grid grid-cols-1 md:grid-cols-2 md:grid-rows-2 shell:min-h-0 shell:flex-1 ${borderless ? "gap-0 bg-black" : "gap-2"}`
            }
          >
            <div className="contents">
            <div
              data-slot-box=""
              className={
                splitMode === 1
                  ? `flex flex-col overflow-hidden bg-surface shell:min-h-0 shell:flex-1 ${borderless ? "rounded-none border-0" : "rounded-lg border border-divider"}`
                  : `flex flex-col overflow-hidden bg-surface shell:min-h-0 ${borderless ? "min-h-0 rounded-none border-0" : "min-h-[12rem] rounded-lg border border-divider"}`
              }
            >
              {!borderless && (
                <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-divider bg-raised px-2 py-1 text-xs">
                  <span className="text-mute">画面 1</span>
                  {renderViewSelector(null, slot1Choice)}
                </div>
              )}
              <div ref={setFirstViewport} className={splitMode === 1 ? "relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-black shell:[container-type:size]" : "relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black"}>
                <div className={slot1Choice !== "main" ? "hidden" : splitMode === 1 ? "contents" : "flex h-full w-full items-center justify-center"}>
                  <VideoStage
                    startSec={startSec + (useLiveClock ? songVideos[0]?.offsetSec ?? 0 : 0)}
                    source={source.videoSource}
                    loading={source.loading}
                    doc={doc}
                    dancers={mainDancers}
                    memberById={memberById}
                    focusMemberId={focusMemberId}
                    selectedTrackId={selectedTrackId}
                    mirror={mirror}
                    showOverlay={showOverlay && !useLiveClock}
                    motionEnabled={motionEnabled}
                    videoOpacity={videoOpacity}
                    skeletonOpacity={skeletonOpacity}
                    skeletonScale={skeletonScale}
                    silhouetteMode={silhouetteMode}
                    backShade={backShade}
                    timeSec={mainTime}
                    followPath={follow && !useLiveClock ? camPath : null}
                    getTime={!youtubeMain && delayMs ? () => mainTime : playback.getTime}
                    delayVideo={source.videoSource.kind === "file" && delayMs > 0 && slot1Choice === "main"}
                    playing={playback.isPlaying}
                    rate={playback.playbackRate}
                    clockHandlers={playback.clockHandlers}
                    onClock={playback.bindClock}
                    onError={source.setLoadError}
                    onToggleOverlay={() => setShowOverlay((v) => !v)}
                    onTogglePlay={togglePlay}
                    onSelectTrack={handlePickDancerInVideo}
                    onPickVideoFile={() => videoInputRef.current?.click()}
                  />
                </div>
                {slot1Choice !== "main" && (() => {
                  const matchedVideo = findVideo(slot1Choice);
                  if (matchedVideo) {
                    return (
                      <SyncedAltVideo
                        compensate={delayMs > 0}
                        key={`slot1_${matchedVideo.id}`}
                        source={matchedVideo}
                        referenceClock={referenceClock}
                        videoOpacity={videoOpacity}
                        tracking={{
                          memberById, focusMemberId, selectedTrackId, showOverlay, motionEnabled,
                          follow: follow && Boolean(focusMemberId), skeletonOpacity, skeletonScale, silhouetteMode, backShade,
                          onSelectTrack: handlePickDancerInVideo,
                        }}
                        currentTime={visualTime + startSec}
                        playing={playback.isPlaying}
                        rate={playback.playbackRate}
                        mirror={mirror}
                      />
                    );
                  }
                  if (resolveSkeleton(slot1Choice)) {
                    return renderSkeleton(slot1Choice);
                  }
                  if (slot1Choice === "3d") {
                    return (
                      <Stage3D
                        doc={doc}
                        stageBounds={stageBounds}
                        dancers={dancers}
                        timeSec={visualTime}
                        trailsByTrack={trailsByTrack}
                        memberById={memberById}
                        focusMemberId={focusMemberId}
                        selectedTrackId={selectedTrackId}
                        mirror={mirror}
                        active={true}
                        onSelectTrack={setSelectedTrackId}
                        className="h-full"
                      />
                    );
                  }
                  return (
                    <StageRadar
                      doc={doc}
                      stageBounds={stageBounds}
                      dancers={dancers}
                      trailsByTrack={trailsByTrack}
                      memberById={memberById}
                      focusMemberId={focusMemberId}
                      selectedTrackId={selectedTrackId}
                      mirror={mirror}
                      loading={source.loading}
                      onSelectTrack={setSelectedTrackId}
                      className="h-full"
                    />
                  );
                })()}
              </div>
            </div>

            {splitMode >= 2 && renderSlot(0)}
            {splitMode === 4 && (
              <>
                {renderSlot(1)}
                {renderSlot(2)}
              </>
            )}
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-divider bg-surface px-3 py-1.5 text-xs">
            <button
              type="button"
              onClick={togglePlay}
              disabled={source.loading}
              className="btn btn-secondary flex h-7 w-7 shrink-0 items-center justify-center p-0"
              title={playback.isPlaying ? "一時停止" : "再生"}
              aria-label={playback.isPlaying ? "一時停止" : "再生"}
            >
              {playback.isPlaying ? (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (playback.isPlaying) togglePlay();
                playback.seek(0);
              }}
              disabled={source.loading}
              className="btn btn-secondary flex h-7 w-7 shrink-0 items-center justify-center p-0"
              title="停止（先頭へ戻す）"
              aria-label="停止"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            </button>
            <span className="w-10 font-mono text-soft tabular-nums">{formatSec(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, playback.duration || 0)}
              step={0.05}
              value={Math.min(currentTime, playback.duration || 0)}
              onChange={(e) => playback.seek(Number(e.target.value))}
              aria-label="再生位置"
              className="h-1.5 flex-1 cursor-pointer accent-amber-400"
            />
            <span className="w-10 text-right font-mono text-mute tabular-nums">{formatSec(playback.duration || 0)}</span>
            {!isPopout && (() => {
              const isSilent = playback.muted || playback.volume <= 0.001;
              const VolIcon = isSilent ? VolumeX : playback.volume <= 0.5 ? Volume1 : Volume2;
              return (
                <div className="ml-1 flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={playback.toggleMute}
                    aria-label={isSilent ? "ミュート解除" : "ミュート"}
                    title="ミュート切替 (M)"
                    className="btn btn-secondary flex h-7 w-7 items-center justify-center p-0"
                  >
                    <VolIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={playback.muted ? 0 : playback.volume}
                    onChange={(e) => playback.changeVolume(Number(e.target.value))}
                    aria-label="音量"
                    title="音量"
                    className="h-1.5 w-20 cursor-pointer accent-amber-400"
                  />
                </div>
              );
            })()}
            {!isPopout && (
              <button
                type="button"
                onClick={() => openPopoutWindow()}
                className="btn btn-secondary ml-1 flex items-center gap-1 px-2 py-1 text-xs"
                title="別窓で開く（サブ画面用・同期再生）"
                aria-label="別窓"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>別窓</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-pressed={isFullscreen}
              className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
              title="表示中の全画面をまとめて全画面表示"
              aria-label={isFullscreen ? "全画面終了" : "全画面"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isFullscreen ? "終了" : "全画面"}</span>
            </button>
          </div>

          {(!isPopout || isFullscreen) && (
            <TransportBar
              key={isFullscreen ? "fullscreen" : "inline"}
              fullscreen={isFullscreen}
              firstViewport={firstViewport}
              loading={source.loading}
              audio={doc.audio}
              isPlaying={playback.isPlaying}
              currentTime={currentTime}
              duration={playback.duration}
              playbackRate={playback.playbackRate}
              metronomeEnabled={playback.metronomeEnabled}
              metronomeVolume={playback.metronomeVolume}
              loopMode={playback.loopMode}
              loopCount={playback.loopCount}
              onChangeLoopCount={playback.changeLoopCount}
              loopRange={playback.loopRange}
              onTogglePlay={togglePlay}
              onSeek={playback.seek}
              onSelectSegment={playback.selectSegment}
              onToggleLoopBar={playback.toggleLoopBar}
              onToggleLoopSection={playback.toggleLoopSection}
              onNudgeBar={playback.nudgeBar}
              onToggleMetronome={playback.toggleMetronome}
              onChangeMetronomeVolume={playback.changeMetronomeVolume}
              onChangeRate={playback.setPlaybackRate}
            />
          )}
        </div>

        {!isPopout && <SidePanel
          render={(tab, active) =>
            tab === "formation" ? (
              <StageRadar
                doc={doc}
                stageBounds={stageBounds}
                dancers={dancers}
                trailsByTrack={trailsByTrack}
                memberById={memberById}
                focusMemberId={focusMemberId}
                selectedTrackId={assignMode ? selectedTrackId : null}
                mirror={mirror}
                loading={source.loading}
                onSelectTrack={onSelectDancer}
                className="h-full"
              />
            ) : tab === "3d" ? (
              <Stage3D
                doc={doc}
                stageBounds={stageBounds}
                dancers={dancers}
                timeSec={visualTime}
                trailsByTrack={trailsByTrack}
                memberById={memberById}
                focusMemberId={focusMemberId}
                selectedTrackId={assignMode ? selectedTrackId : null}
                mirror={mirror}
                active={active}
                onSelectTrack={onSelectDancer}
                className="h-full"
              />
            ) : (
              <MemberFollowPanel
                member={memberById.get(focusMemberId ?? "") ?? null}
                hasFootage={camPath !== null}
                follow={follow}
                onToggleFollow={() => setFollow((v) => !v)}
              >
                {active && (
                  <StageRadar
                    doc={doc}
                    stageBounds={stageBounds}
                    dancers={dancers}
                    trailsByTrack={trailsByTrack}
                    memberById={memberById}
                    focusMemberId={focusMemberId}
                    selectedTrackId={assignMode ? selectedTrackId : null}
                    mirror={mirror}
                    loading={source.loading}
                    onSelectTrack={onSelectDancer}
                    className="h-full"
                  />
                )}
              </MemberFollowPanel>
            )
          }
          members={
            <FocusChips roster={roster} focusMemberId={focusMemberId} onToggleFocusMember={toggleFocus} />
          }
          footer={
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-end">
                <button
                  type="button"
                  aria-pressed={assignMode}
                  onClick={() => {
                    setAssignMode((v) => {
                      if (v) setSelectedTrackId(null);
                      return !v;
                    });
                  }}
                  className="btn btn-quiet px-2 py-1 text-xs"
                  title="トラック割り当て編集モードの切替"
                >
                  割当編集 {assignMode ? "ON" : "OFF"}
                </button>
              </div>
              {assignMode && (
                <TrackAssignBar
                  loading={source.loading}
                  doc={doc}
                  roster={roster}
                  trackIds={trackIds}
                  activeTrackIds={dancers.map((d) => d.track_id)}
                  selectedTrackId={selectedTrackId}
                  onSelectTrack={setSelectedTrackId}
                  onAssignMember={source.assignTrack}
                />
              )}
            </div>
          }
        />}
      </main>
    </div>
  );
}

export default App;
