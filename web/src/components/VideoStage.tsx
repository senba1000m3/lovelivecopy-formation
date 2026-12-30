import { syncMutedVideo } from "../lib/syncMutedVideo";
import { useMutedYouTube } from "../hooks/useMutedYouTube";
import { labelAt, type LabelBox } from "../lib/memberLabels";
import { useEffect, useMemo, useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { DancerObservation, FormationDocument, Member } from "@shared/schema/formation.ts";
import type { VideoSource } from "../hooks/useFormationSource";
import {
  computeContainRect,
  drawOverlay,
  pickTrack,
  type OverlayGeometry,
} from "../lib/videoOverlay";
import {
  createFileClock,
  createYouTubeClock,
  practiceClock,
  type VideoClock,
  type VideoClockHandlers,
} from "../lib/videoClock";
import { estimateMotion } from "../lib/estimateMotion";
import { trackKeyAction } from "../lib/trackCycle";
import { followTransform, viewRect, type CropPath } from "../lib/cropPath";

interface VideoStageProps {
  startSec: number;
  delayVideo: boolean;
  playing: boolean;
  rate: number;
  source: VideoSource;
  loading: boolean;
  doc: FormationDocument;
  dancers: DancerObservation[];
  memberById: Map<string, Member>;
  focusMemberId: string | null;
  selectedTrackId: number | null;
  mirror: boolean;
  showOverlay: boolean;
  motionEnabled?: boolean;
  videoOpacity?: number;
  skeletonOpacity?: number;
  skeletonScale?: number;
  silhouetteMode?: boolean;
  backShade?: boolean;
  timeSec: number;
  followPath: CropPath | null;
  getTime: () => number;
  clockHandlers: Omit<VideoClockHandlers, "onError">;
  onClock: (clock: VideoClock | null) => void;
  onError: (message: string) => void;
  onToggleOverlay: () => void;
  onTogglePlay: () => void;
  onSelectTrack: (trackId: number | null) => void;
  onPickVideoFile: () => void;
}

export function VideoStage({
  startSec,
  delayVideo,
  playing,
  rate,
  source,
  loading,
  doc,
  dancers,
  memberById,
  focusMemberId,
  selectedTrackId,
  mirror,
  showOverlay,
  motionEnabled = false,
  videoOpacity = 1,
  skeletonOpacity = 1,
  skeletonScale = 1,
  silhouetteMode = false,
  backShade = true,
  timeSec,
  followPath,
  getTime,
  clockHandlers,
  onClock,
  onError,
  onTogglePlay,
  onSelectTrack,
  onPickVideoFile,
}: VideoStageProps) {
  const estimates = useMemo(() => showOverlay && motionEnabled
    ? estimateMotion(doc, dancers, timeSec) : undefined, [showOverlay, motionEnabled, doc, dancers, timeSec]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const labelBoxes = useRef<LabelBox[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomRef = useRef<HTMLDivElement | null>(null);
  const getTimeRef = useRef(getTime);
  getTimeRef.current = getTime;
  const onClockRef = useRef(onClock);
  onClockRef.current = onClock;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const youtubeId = source.kind === "youtube" ? source.id : null;
  const [inAd, setInAd] = useState(false);
  const [ytInteract, setYtInteract] = useState(false);
  const delayed = useMutedYouTube(
    delayVideo && youtubeId ? youtubeId : undefined, startSec + timeSec,
    !inAd && !ytInteract, playing && timeSec > 0, rate, true,
  );
  const showDelayed = delayVideo && !inAd && !ytInteract && !!delayed.clock && !delayed.failed;
  const adVisible = inAd || (showDelayed && delayed.inAd);
  const allowYtPointer = source.kind === "youtube" && (adVisible || ytInteract);
  const mirrorVideo = allowYtPointer ? false : mirror !== (source.kind === "youtube" && source.flipped === true);
  const fileUrl = source.kind === "file" ? source.url : null;

  useEffect(() => {
    setInAd(false);
    setYtInteract(false);
  }, [youtubeId, fileUrl]);

  useEffect(() => {
    const container = hostRef.current;
    if (!youtubeId || !container) return;
    let cancelled = false;
    let created: VideoClock | null = null;
    createYouTubeClock({
      container,
      videoId: youtubeId,
      startSeconds: startSec,
      width: "100%",
      height: "100%",
      handlers: {
        ...clockHandlers,
        onError: (m) => onErrorRef.current(m),
        onAdChange: (ad) => { if (!cancelled) setInAd(ad); },
      },
    })
      .then((clock) => {
        if (cancelled) {
          clock.destroy();
          return;
        }
        created = clock;
        if (startSec) clock.seek(startSec);
        onClockRef.current(practiceClock(clock, startSec));
      })
      .catch((err: unknown) => {
        if (!cancelled) onErrorRef.current(err instanceof Error ? err.message : "Player failed");
      });
    return () => {
      cancelled = true;
      created?.destroy();
      onClockRef.current(null);
    };
  }, [clockHandlers, youtubeId, startSec]);

  useEffect(() => {
    const video = videoRef.current;
    if (!fileUrl || !video) return;
    const clock = createFileClock(video, { ...clockHandlers, onError: (m) => onErrorRef.current(m) });
    if (startSec) clock.seek(startSec);
    onClockRef.current(practiceClock(clock, startSec));
    return () => {
      clock.destroy();
      onClockRef.current(null);
    };
  }, [clockHandlers, fileUrl, startSec]);

  const delayedRef = useRef<HTMLVideoElement>(null);
  const lastSeek = useRef(-Infinity);
  const previousTime = useRef<number | null>(null);
  useEffect(() => {
    const delayed = delayedRef.current;
    const prev = previousTime.current;
    previousTime.current = delayed ? timeSec : null;
    if (!delayed) return;
    const jump = prev === null || timeSec < prev - 0.1 || timeSec > prev + 0.35;
    syncMutedVideo(delayed, startSec + timeSec, playing && timeSec > 0, rate, lastSeek, jump || !playing);
  }, [delayVideo, fileUrl, startSec, timeSec, playing, rate]);

  const geometryAt = (rect: { width: number; height: number }): OverlayGeometry => {
    const video = videoRef.current;
    const mediaW = video && video.videoWidth > 0 ? video.videoWidth : doc.video.width || 1280;
    const mediaH = video && video.videoHeight > 0 ? video.videoHeight : doc.video.height || 720;
    const fit = computeContainRect(rect.width, rect.height, mediaW, mediaH);
    if (!followPath) return { fit, mediaW, mediaH, mirror };
    const docW = doc.video.width || mediaW;
    const docH = doc.video.height || mediaH;
    const fps = doc.video.fps || 30;
    const frame = (getTimeRef.current() - (doc.frames[0]?.t ?? 0)) * fps;
    const zoom = followTransform(viewRect(followPath, frame, docW, docH), docW, docH, fit, mirror);
    const zoomEl = zoomRef.current;
    if (zoomEl) zoomEl.style.transform = `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.k})`;
    return { fit: zoom.fit, mediaW, mediaH, mirror };
  };
  const geometryAtRef = useRef(geometryAt);
  geometryAtRef.current = geometryAt;

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const zoomEl = zoomRef.current;

    const draw = () => {
      const rect = box.getBoundingClientRect();
      const geometry = geometryAtRef.current(rect);
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      labelBoxes.current = [];
      if (!showOverlay || (source.kind === "none" && loading)) return;
      labelBoxes.current = drawOverlay(ctx, geometry, {
        doc,
        dancers,
        memberById,
        focusMemberId,
        selectedTrackId,
        estimates,
        skeletonOpacity,
        skeletonScale,
        silhouetteMode,
        backShade,
      }, { x: 0, y: 0, w: rect.width, h: rect.height });
    };

    draw();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      draw();
    };
    if (followPath) raf = requestAnimationFrame(tick);
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (zoomEl) zoomEl.style.transform = "";
    };
  }, [backShade, dancers, doc, estimates, focusMemberId, followPath, loading, memberById, mirror, selectedTrackId, showOverlay, silhouetteMode, skeletonOpacity, skeletonScale, source.kind]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const box = boxRef.current;
    if (!box) return;
    if (!showOverlay) {
      onTogglePlay();
      return;
    }
    const rect = box.getBoundingClientRect();
    const track = labelAt(labelBoxes.current, e.clientX - rect.left, e.clientY - rect.top) ?? pickTrack(
      geometryAt(rect),
      dancers,
      e.clientX - rect.left,
      e.clientY - rect.top,
    );
    if (track !== null) onSelectTrack(track);
    else onTogglePlay();
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onTogglePlay();
      return;
    }
    if (!showOverlay) return;
    const action = trackKeyAction(e.key, dancers, selectedTrackId, mirror);
    if (!action.handled) return;
    e.preventDefault();
    onSelectTrack(action.trackId ?? null);
  };

  return (
    <div
      ref={boxRef}
      className="@container relative mx-auto video-box aspect-video flex-none overflow-hidden rounded-lg bg-black shell:w-[min(100%,calc(100cqh*16/9))]"
    >
      <div ref={zoomRef} className={`${allowYtPointer ? "pointer-events-auto z-10" : "pointer-events-none"} absolute inset-0 origin-top-left will-change-transform`}>
        <div
          className={`h-full w-full transition-transform duration-150 ${mirrorVideo ? "-scale-x-100" : ""}`}
          style={{ opacity: videoOpacity }}
        >
          {source.kind === "youtube" && (
            <div className="relative h-full w-full">
              <div ref={hostRef} className={`yt-host h-full w-full ${allowYtPointer ? "yt-interact" : ""}`} />
              {delayVideo && (
                <div className={`absolute inset-0 bg-black ${showDelayed ? "" : "invisible"}`}>
                  <div ref={delayed.ytHostRef} className={`yt-host h-full w-full ${delayed.inAd ? "yt-interact" : ""}`} />
                </div>
              )}
            </div>
          )}
          {source.kind === "file" && (
            <video
              hidden={delayVideo}
              ref={videoRef}
              src={source.url}
              playsInline
              preload="auto"
              className="h-full w-full object-contain"
            />
          )}
          {delayVideo && fileUrl && (
            <video ref={delayedRef} src={fileUrl} muted playsInline preload="auto"
              className="h-full w-full object-contain" />
          )}
        </div>
      </div>

      {source.kind === "youtube" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setYtInteract((v) => !v);
          }}
          aria-pressed={allowYtPointer}
          title="YouTube プレーヤーを直接クリック（広告スキップ・バナーを閉じる）"
          className={`absolute right-2 top-2 z-20 rounded px-2 py-0.5 text-[11px] font-medium backdrop-blur transition ${
            adVisible
              ? "bg-amber-500/90 text-black"
              : ytInteract
                ? "bg-accent text-fg"
                : "bg-black/55 text-white/80 hover:bg-black/80 hover:text-white"
          }`}
        >
          {adVisible ? "広告中・スキップ可" : ytInteract ? "YT操作中（終了）" : "YT操作"}
        </button>
      )}

      {delayVideo && youtubeId && delayed.failed && (
        <span className="absolute left-2 top-2 z-20 bg-black/80 p-1 text-xs text-white">映像の遅延補正を開始できませんでした</span>
      )}
      {source.kind === "none" && (
        <div
          role="status"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black px-6 text-center"
        >
          <p className="text-sm text-soft">
            {loading
              ? "Loading song"
              : "No video loaded. Stage views run on the demo clock. Load an .mp4 to see the footage."}
          </p>
          {!loading && (
            <button type="button" onClick={onPickVideoFile} className="btn btn-secondary">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Load .mp4
            </button>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        onKeyDown={handleCanvasKeyDown}
        tabIndex={source.kind === "none" ? -1 : 0}
        role="group"
        aria-label="Video. Space plays or pauses. Left and right arrows pick a dancer, Escape clears."
        className={`absolute inset-0 z-10 h-full w-full -outline-offset-2 ${
          source.kind === "none" || allowYtPointer ? "pointer-events-none" : showOverlay ? "cursor-crosshair" : "cursor-pointer"
        }`}
      />
    </div>
  );
}
