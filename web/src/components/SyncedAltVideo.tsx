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
  const [inAd, setInAd] = useState(false);
  const [ytInteract, setYtInteract] = useState(false);
  const lastSeek = useRef(-Infinity);
  const previousTarget = useRef<number | null>(null);
  const driftSince = useRef<number | null>(null);
  const { seconds: targetT, active, wait } = videoClipTime(source, currentTime, offsetSec);
  const shouldPlay = active && playing;
  const localSrc = source.mediaUrl ?? (source.localUrl
    ? (/^(https?:|blob:|\/)/.test(source.localUrl) ? source.localUrl : baseUrl(source.localUrl))
    : null);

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
        onAdChange: (ad) => { if (!cancelled) setInAd(ad); },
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
    const now = performance.now();
    const previous = previousTarget.current;
    previousTarget.current = targetT;
    const timelineJump = previous === null || targetT < previous - 0.1 || targetT > previous + 0.35;
    const immediate = !shouldPlay || timelineJump;
    if (localSrc && videoRef.current) {
      const v = videoRef.current;
      const error = targetT - v.currentTime;
      const jump = Math.abs(error) > (shouldPlay ? 0.14 : 0.008);
      const correction = shouldPlay && !jump ? Math.max(-0.05, Math.min(0.05, error * 0.7)) : 0;
      const speed = rate * (1 + correction);
      if (Math.abs(v.playbackRate - speed) > 0.003) v.playbackRate = speed;
      if (jump && (immediate || (!v.seeking && now - lastSeek.current > 1000))) {
        v.currentTime = targetT;
        lastSeek.current = now;
      }
      if (shouldPlay && v.paused) void v.play().catch(() => {});
      else if (!shouldPlay && !v.paused) v.pause();
      return;
    }
    if (!clock || !active) return;
    const drift = Math.abs(clock.now() - targetT);
    if (drift <= (shouldPlay ? 0.15 : 0.05)) {
      driftSince.current = null;
      return;
    }
    // Give the iframe time to report playback after buffering or seeking.
    driftSince.current ??= now;
    if (!immediate && (now - lastSeek.current < 1500 || now - driftSince.current < 350)) return;
    clock.seek(targetT);
    lastSeek.current = now;
    driftSince.current = null;
  }, [clock, localSrc, targetT, active, shouldPlay, rate]);

  useEffect(() => {
    if (!clock || localSrc) return;
    clock.setRate(rate);
    if (shouldPlay) clock.play();
    else clock.pause();
  }, [clock, localSrc, shouldPlay, rate]);

  if (!localSrc && source.bilibiliId) {
    return <BilibiliVideo id={source.bilibiliId} label={source.label} time={targetT} rate={rate} playing={shouldPlay} />;
  }

  const isYouTube = !localSrc && Boolean(source.youtubeId);
  const allowYtPointer = isYouTube && (inAd || ytInteract);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-black ${allowYtPointer ? "" : "cursor-pointer"}`}
      onClick={() => { if (!allowYtPointer) onTogglePlay?.(); }}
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
      <div ref={media} className={`${allowYtPointer ? "pointer-events-auto z-10" : "pointer-events-none"} absolute inset-0 origin-top-left`} style={{ opacity: videoOpacity }}>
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
            className={`h-full w-full ${!allowYtPointer && mirror !== Boolean(source.flipped) ? "-scale-x-100" : ""}`}
          />
        )}
      </div>
      {isYouTube && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setYtInteract((v) => !v);
          }}
          aria-pressed={allowYtPointer}
          title="YouTube プレーヤーを直接クリック（広告スキップ・バナーを閉じる）"
          className={`absolute right-2 top-2 z-20 rounded px-2 py-0.5 text-[11px] font-medium backdrop-blur transition ${
            inAd
              ? "bg-amber-500/90 text-black"
              : ytInteract
                ? "bg-accent text-fg"
                : "bg-black/55 text-white/80 hover:bg-black/80 hover:text-white"
          }`}
        >
          {inAd ? "広告中・スキップ可" : ytInteract ? "YT操作中（終了）" : "YT操作"}
        </button>
      )}
      {source.trackingFile && (
        <ReferenceOverlay
          file={source.trackingFile}
          media={media}
          options={tracking}
          mirror={mirror}
          passthrough={allowYtPointer}
          time={!shouldPlay ? targetT : localSrc ? videoRef.current?.currentTime ?? targetT : clock?.now() ?? targetT}
        />
      )}
    </div>
  );
}

function BilibiliVideo({ id, label, time, rate, playing }: {
  id: string; label: string; time: number; rate: number; playing: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [start, setStart] = useState(Math.floor(time));
  const [status, setStatus] = useState("");
  const latest = useRef({ time, rate, playing });
  latest.current = { time, rate, playing };
  useEffect(() => {
    const origin = "https://player.bilibili.com";
    let lastReply = 0;
    const receive = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || e.data?.type !== "formation:status") return;
      lastReply = performance.now();
      setStatus(e.data.status);
    };
    window.addEventListener("message", receive);
    const timer = window.setInterval(() => {
      frame.current?.contentWindow?.postMessage({ type: "formation:sync", ...latest.current }, origin);
      if (performance.now() - lastReply > 2500) setStatus("");
    }, 100);
    return () => {
      clearInterval(timer);
      window.removeEventListener("message", receive);
    };
  }, []);
  return (
    <div className="flex h-full w-full flex-col">
      <iframe ref={frame} title={label} className="min-h-0 w-full flex-1" allow="autoplay" allowFullScreen
        src={`https://player.bilibili.com/player.html?bvid=${encodeURIComponent(id)}&autoplay=0&danmaku=0&t=${start}`} />
      <button className="bg-raised py-1 text-xs text-soft" disabled={Boolean(status)}
        onClick={() => setStart(Math.floor(time))}>
        {status === "ready" ? "同期中" : status === "blocked" ? "映像をクリックして再生" : status ? "同期準備中…"
          : `個別再生・練習位置に移動（${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, "0")}）`}
      </button>
    </div>
  );
}
