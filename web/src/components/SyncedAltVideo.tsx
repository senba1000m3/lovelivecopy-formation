import { useEffect, useRef, useState } from "react";
import { baseUrl, videoClipTime, type SongVideoSource } from "../lib/songLoader";
import { createYouTubeClock, type VideoClock } from "../lib/videoClock";
import { ReferenceOverlay, type TrackingOptions } from "./ReferenceOverlay";

interface SyncedAltVideoProps {
  tracking: TrackingOptions;
  source: SongVideoSource;
  currentTime: number;
  playing: boolean;
  rate: number;
  mirror: boolean;
  videoOpacity?: number;
  referenceClock?: React.RefObject<{ id: string; clock: Pick<VideoClock, "now"> } | null>;
  onTogglePlay?: () => void;
}

export function SyncedAltVideo({ source, currentTime, playing, rate, mirror, tracking, referenceClock, videoOpacity = 1, onTogglePlay }: SyncedAltVideoProps) {
  const media = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const offsetSec = source.offsetSec ?? 0;
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const [clock, setClock] = useState<VideoClock | null>(null);
  const [failed, setFailed] = useState(false);
  const lastSeek = useRef(-Infinity);
  const { seconds: targetT, active, wait } = videoClipTime(source, currentTime, offsetSec);
  const shouldPlay = active && playing;
  const localSrc = source.localUrl
    ? (/^(https?:|blob:|\/)/.test(source.localUrl) ? source.localUrl : baseUrl(source.localUrl))
    : null;

  useEffect(() => {
    if (!referenceClock || !source.trackingFile || failed) return;
    const video = videoRef.current;
    const timer = video ? { now: () => video.currentTime } : clock;
    if (!timer) return;
    referenceClock.current = { id: source.id, clock: timer };
    return () => {
      if (referenceClock.current?.clock === timer) referenceClock.current = null;
    };
  }, [source.id, source.trackingFile, localSrc, clock, referenceClock, failed]);

  useEffect(() => {
    if (localSrc || !source.youtubeId || !ytHostRef.current) return;
    let cancelled = false;
    let created: VideoClock | null = null;
    void createYouTubeClock({
      container: ytHostRef.current,
      videoId: source.youtubeId,
      width: "100%",
      height: "100%",
      startSeconds: targetT,
      handlers: {
        onPlayingChange: () => {},
        onEnded: () => {},
        onDuration: () => {},
        onError: () => { if (!cancelled) setFailed(true); },
      },
    }).then((clock) => {
      if (cancelled) {
        clock.destroy();
        return;
      }
      created = clock;
      clock.setMuted(true);
      setClock(clock);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      created?.destroy();
    };
  }, [source.youtubeId, localSrc]);

  useEffect(() => {
    if (localSrc && videoRef.current) {
      const v = videoRef.current;
      const error = targetT - v.currentTime;
      const jump = Math.abs(error) > (shouldPlay ? 0.14 : 0.008);
      const correction = shouldPlay && !jump ? Math.max(-0.05, Math.min(0.05, error * 0.7)) : 0;
      const speed = rate * (1 + correction);
      if (Math.abs(v.playbackRate - speed) > 0.003) v.playbackRate = speed;
      if (jump) {
        v.currentTime = targetT;
      }
      if (shouldPlay && v.paused) void v.play().catch(() => {});
      else if (!shouldPlay && !v.paused) v.pause();
      return;
    }
    if (!clock || !active) return;
    const now = performance.now();
    const drift = Math.abs(clock.now() - targetT);
    if (drift > (shouldPlay ? 0.15 : 0.05) &&
        (!shouldPlay || now - lastSeek.current > 1500 || drift > 2)) {
      clock.seek(targetT);
      lastSeek.current = now;
    }
  }, [clock, localSrc, targetT, active, shouldPlay, rate]);

  useEffect(() => {
    if (!clock || localSrc) return;
    clock.setRate(rate);
    if (shouldPlay) clock.play();
    else clock.pause();
  }, [clock, localSrc, shouldPlay, rate]);

  if (!localSrc && source.bilibiliId) {
    return <IndependentVideo id={source.bilibiliId} label={source.label} time={Math.floor(targetT)} />;
  }

  return (
    <div
      className="relative h-full w-full cursor-pointer overflow-hidden bg-black"
      onClick={() => onTogglePlay?.()}
    >
      {failed && !localSrc && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black text-sm text-white">
          映像を読み込めません。別の映像を選択してください。
        </div>
      )}
      {!active && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black text-sm text-white">
          {wait ? `映像開始まであと${wait}秒` : "映像は終了しました"}
        </div>
      )}
      <div ref={media} className="pointer-events-none absolute inset-0 origin-top-left" style={{ opacity: videoOpacity }}>
        {localSrc ? (
          <video
            ref={videoRef}
            src={localSrc}
            muted
            playsInline
            preload="auto"
            className={`h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
          />
        ) : (
          <div
            ref={ytHostRef}
            className={`h-full w-full ${mirror ? "-scale-x-100" : ""}`}
          />
        )}
      </div>
      {source.trackingFile && (
        <ReferenceOverlay
          file={source.trackingFile}
          media={media}
          options={tracking}
          mirror={mirror}
          time={!shouldPlay ? targetT : localSrc ? videoRef.current?.currentTime ?? targetT : clock?.now() ?? targetT}
        />
      )}
    </div>
  );
}

function IndependentVideo({ id, label, time }: { id: string; label: string; time: number }) {
  const [start, setStart] = useState(time);
  return (
    <div className="flex h-full w-full flex-col">
      <iframe title={label} className="min-h-0 w-full flex-1" allowFullScreen
        src={`https://player.bilibili.com/player.html?bvid=${encodeURIComponent(id)}&autoplay=0&danmaku=0&t=${start}`} />
      <button className="bg-raised py-1 text-xs text-soft" onClick={() => setStart(time)}>
        個別再生・練習位置に移動（{Math.floor(time / 60)}:{String(time % 60).padStart(2, "0")}）
      </button>
    </div>
  );
}
