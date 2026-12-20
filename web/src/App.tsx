import { ExternalLink, Columns2, Eye, EyeOff, FlipHorizontal2, Focus, Grid2x2, Maximize2, Minimize2, Pause, Play, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildCropPath } from "./lib/cropPath";
import { AppHeader } from "./components/AppHeader";
import { FocusChips } from "./components/FocusChips";
import { MemberFollowPanel } from "./components/MemberFollowPanel";
import { SidePanel, type PanelTab } from "./components/SidePanel";
import { Stage3D } from "./components/Stage3D";
import { StageRadar } from "./components/StageRadar";
import { SyncedAltVideo } from "./components/SyncedAltVideo";
import { TrackAssignBar } from "./components/TrackAssignBar";
import { TransportBar } from "./components/TransportBar";
import { VideoStage } from "./components/VideoStage";
import { useFormationSource } from "./hooks/useFormationSource";
import { usePlayback } from "./hooks/usePlayback";
import { isPlayerErrorMessage } from "./lib/videoClock";
import {
  IKIZULIVE_ROSTER,
  collectTrackIds,
  collectTrailsByTrack,
  computeStageYBounds,
  interpolateDancersAtTime,
} from "./lib/formationLookup";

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
  const [mirror, setMirror] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [focusMemberId, setFocusMemberId] = useState<string | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>("formation");
  const [follow, setFollow] = useState(true);
  const [splitMode, setSplitMode] = useState<1 | 2 | 4>(() => {
    const p = new URLSearchParams(window.location.search).get("split");
    return p === "2" ? 2 : p === "4" ? 4 : 1;
  });
  const [videoOpacity, setVideoOpacity] = useState(1);
  const [skeletonScale, setSkeletonScale] = useState(1);
  const [slot1Choice, setSlot1Choice] = useState<string>(
    () => new URLSearchParams(window.location.search).get("slot") || "main",
  );
  const [slotChoices, setSlotChoices] = useState<[string, string, string]>(["", "", ""]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isPopout = useMemo(() => new URLSearchParams(window.location.search).get("popout") === "1", []);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);

  const playerColumnRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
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
  }, [playback]);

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
            follow: boolean;
            focusMemberId: string | null;
            videoOpacity: number;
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
        setFollow(msg.follow);
        setFocusMemberId(msg.focusMemberId);
        setVideoOpacity(msg.videoOpacity);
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
      follow,
      focusMemberId,
      videoOpacity,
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
    follow,
    focusMemberId,
    videoOpacity,
    skeletonScale,
  ]);

  const openPopoutWindow = (slot?: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("popout", "1");
    url.searchParams.set("split", slot ? "1" : String(splitMode));
    if (slot) url.searchParams.set("slot", slot);
    else url.searchParams.delete("slot");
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
    setFocusMemberId(null);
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
  const camPath = useMemo(
    () => (focusMemberId && follow ? buildCropPath(doc, focusMemberId) : null),
    [doc, focusMemberId, follow],
  );
  const stageBounds = useMemo(() => computeStageYBounds(doc), [doc]);
  const trackIds = useMemo(() => collectTrackIds(doc), [doc]);
  const dancers = useMemo(() => interpolateDancersAtTime(doc, currentTime), [doc, currentTime]);
  const trailsByTrack = useMemo(() => collectTrailsByTrack(doc, currentTime, 1.5), [doc, currentTime]);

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

  const onFile = (handler: (file: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) handler(file);
  };

  const toggleFocus = (id: string) => setFocusMemberId((prev) => (prev === id ? null : id));
  const handlePickDancerInVideo = (trackId: number | null) => {
    setSelectedTrackId(trackId);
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
  const songVideos = headerSong?.videos ?? [];
  const renderSlotOptions = (isSlot1: boolean) => {
    const trackedVideos = isSlot1
      ? songVideos.slice(1).filter((v) => Boolean(v.trackingFile))
      : songVideos.filter((v, i) => i === 0 || Boolean(v.trackingFile));
    const plainVideos = songVideos.filter((v, i) => i > 0 && !v.trackingFile);
    return (
      <>
        <optgroup label="追跡あり">
          {isSlot1 && <option value="main">{songVideos[0]?.label ?? "メイン動画"}</option>}
          {trackedVideos.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </optgroup>
        {plainVideos.length > 0 && (
          <optgroup label="通常映像">
            {plainVideos.map((v) => (
              <option key={v.id} value={v.id}>{v.label}</option>
            ))}
          </optgroup>
        )}
        <optgroup label="ステージ表示">
          <option value="radar">2D フォーメーション</option>
          <option value="3d">3D ステージ</option>
        </optgroup>
      </>
    );
  };
  const resolveSlot = (idx: 0 | 1 | 2): string => {
    const chosen = slotChoices[idx];
    if (chosen === "radar" || chosen === "3d") return chosen;
    if (chosen && songVideos.some((v) => v.id === chosen)) return chosen;
    if (songVideos[idx + 1]) return songVideos[idx + 1].id;
    return idx === 2 ? "3d" : "radar";
  };
  const setSlot = (idx: 0 | 1 | 2, value: string) => {
    setSlotChoices((prev) => {
      const next: [string, string, string] = [...prev];
      next[idx] = value;
      return next;
    });
  };
  const renderSlot = (idx: 0 | 1 | 2) => {
    const choice = resolveSlot(idx);
    const matchedVideo = songVideos.find((v) => v.id === choice);
    return (
      <div data-slot-box="" className="flex min-h-[12rem] flex-col overflow-hidden rounded-lg border border-divider bg-surface shell:min-h-0">
        {!isFullscreen && (
          <div className="flex items-center justify-between gap-2 border-b border-divider bg-raised px-2 py-1 text-xs">
            <span className="text-mute">画面 {idx + 2}</span>
            <select
              value={choice}
              onChange={(e) => setSlot(idx, e.target.value)}
              aria-label={`画面 ${idx + 2} の表示`}
              className="rounded border border-edge bg-surface px-1.5 py-0.5 text-xs text-fg"
            >
              {renderSlotOptions(false)}
            </select>
          </div>
        )}
        <div className="min-h-0 flex-1 bg-ink">
          {matchedVideo ? (
            <SyncedAltVideo
              key={`${idx}_${matchedVideo.id}`}
              source={matchedVideo}
              videoOpacity={videoOpacity}
              tracking={{
                memberById, focusMemberId, selectedTrackId, showOverlay, motionEnabled,
                follow: follow && Boolean(focusMemberId),
                skeletonScale,
                onSelectTrack: handlePickDancerInVideo,
              }}
              currentTime={currentTime + startSec}
              playing={playback.isPlaying}
              rate={playback.playbackRate}
              mirror={mirror}
            />
          ) : choice === "3d" ? (
            <Stage3D
              doc={doc}
              stageBounds={stageBounds}
              dancers={dancers}
              timeSec={currentTime}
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
  const startSec = source.song?.trimStartSec ?? 0;

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-ink text-fg shell:h-[100dvh] shell:overflow-hidden">
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/*"
        onChange={onFile(source.pickVideoFile)}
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
          className={`flex flex-col shell:min-h-0 ${isFullscreen ? "h-screen w-screen gap-2 bg-black p-2" : isPopout ? "min-h-0 flex-1 gap-2" : "gap-3"}`}
        >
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
                title="4画面で同期再生（メイン動画 / アニメMV / 2D隊形 / 3Dステージ）"
              >
                <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />4
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
              <div className="flex items-center gap-1">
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
                  onClick={() => {
                    if (!showOverlay) setShowOverlay(true);
                    setMotionEnabled((v) => !showOverlay || !v);
                  }}
                  aria-pressed={motionEnabled && showOverlay}
                  className="btn btn-secondary flex w-[4.1rem] shrink-0 items-center justify-center gap-1 px-1.5 py-1 text-xs tabular-nums"
                  title="隠れたメンバーの推定動作を破線で表示"
                >
                  <span>推定</span>
                  <span className="inline-block w-[1.6rem] text-left">{motionEnabled && showOverlay ? "ON" : "OFF"}</span>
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
          </div>

          <div
            className={
              splitMode === 1
                ? "flex flex-col justify-center shell:min-h-0 shell:flex-1 shell:[container-type:size]"
                : splitMode === 2
                  ? "grid grid-cols-1 gap-2 md:grid-cols-2 shell:min-h-0 shell:flex-1"
                  : "grid grid-cols-1 gap-2 md:grid-cols-2 md:grid-rows-2 shell:min-h-0 shell:flex-1"
            }
          >
            <div data-slot-box="" className={splitMode === 1 ? "flex flex-col overflow-hidden rounded-lg border border-divider bg-surface shell:min-h-0 shell:flex-1" : "flex min-h-[12rem] flex-col overflow-hidden rounded-lg border border-divider bg-surface shell:min-h-0"}>
              {!isFullscreen && (
                <div className="flex items-center justify-between gap-2 border-b border-divider bg-raised px-2 py-1 text-xs">
                  <span className="text-mute">画面 1</span>
                  <select
                    value={slot1Choice}
                    onChange={(e) => setSlot1Choice(e.target.value)}
                    aria-label="画面 1 の表示"
                    className="rounded border border-edge bg-surface px-1.5 py-0.5 text-xs text-fg"
                  >
                    {renderSlotOptions(true)}
                  </select>
                </div>
              )}
              <div className={splitMode === 1 ? "relative flex min-h-0 flex-1 flex-col justify-center bg-ink shell:[container-type:size]" : "relative min-h-0 flex-1 bg-ink"}>
                <div className={slot1Choice !== "main" ? "hidden" : splitMode === 1 ? "contents" : "h-full w-full"}>
                  <VideoStage
                    startSec={startSec}
                    source={source.videoSource}
                    loading={source.loading}
                    doc={doc}
                    dancers={dancers}
                    memberById={memberById}
                    focusMemberId={focusMemberId}
                    selectedTrackId={selectedTrackId}
                    mirror={mirror}
                    showOverlay={showOverlay}
                    motionEnabled={motionEnabled}
                    videoOpacity={videoOpacity}
                    skeletonScale={skeletonScale}
                    timeSec={currentTime}
                    followPath={follow ? camPath : null}
                    getTime={playback.getTime}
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
                  const matchedVideo = songVideos.find((v) => v.id === slot1Choice);
                  if (matchedVideo) {
                    return (
                      <SyncedAltVideo
                        key={`slot1_${matchedVideo.id}`}
                        source={matchedVideo}
                        videoOpacity={videoOpacity}
                        tracking={{
                          memberById, focusMemberId, selectedTrackId, showOverlay,
                          follow: follow && panelTab === "cam",
                          onSelectTrack: setSelectedTrackId,
                        }}
                        currentTime={currentTime + startSec}
                        playing={playback.isPlaying}
                        rate={playback.playbackRate}
                        mirror={mirror}
                      />
                    );
                  }
                  if (slot1Choice === "3d") {
                    return (
                      <Stage3D
                        doc={doc}
                        stageBounds={stageBounds}
                        dancers={dancers}
                        timeSec={currentTime}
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

          {!isFullscreen && !isPopout && (
            <TransportBar
              loading={source.loading}
              audio={doc.audio}
              isPlaying={playback.isPlaying}
              currentTime={currentTime}
              duration={playback.duration}
              playbackRate={playback.playbackRate}
              volume={playback.volume}
              muted={playback.muted}
              mirror={mirror}
              metronomeEnabled={playback.metronomeEnabled}
              loopMode={playback.loopMode}
              loopRange={playback.loopRange}
              onTogglePlay={togglePlay}
              onSeek={playback.seek}
              onSelectSegment={playback.selectSegment}
              onToggleLoopBar={playback.toggleLoopBar}
              onToggleLoopSection={playback.toggleLoopSection}
              onNudgeBar={playback.nudgeBar}
              onToggleMetronome={playback.toggleMetronome}
              onChangeRate={playback.setPlaybackRate}
              onChangeVolume={playback.changeVolume}
              onToggleMute={playback.toggleMute}
              onToggleMirror={() => setMirror((v) => !v)}
            />
          )}
        </div>

        {!isPopout && <SidePanel
          onTabChange={setPanelTab}
          render={(tab, active) =>
            tab === "formation" ? (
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
            ) : tab === "3d" ? (
              <Stage3D
                doc={doc}
                stageBounds={stageBounds}
                dancers={dancers}
                timeSec={currentTime}
                trailsByTrack={trailsByTrack}
                memberById={memberById}
                focusMemberId={focusMemberId}
                selectedTrackId={selectedTrackId}
                mirror={mirror}
                active={active}
                onSelectTrack={setSelectedTrackId}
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
                    selectedTrackId={selectedTrackId}
                    mirror={mirror}
                    loading={source.loading}
                    onSelectTrack={setSelectedTrackId}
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
          }
        />}
      </main>
    </div>
  );
}

export default App;
