import { ExternalLink, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { videoClipTime, type SongVideoSource } from "../lib/songLoader";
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
}

export function SyncedAltVideo({ source, currentTime, playing, rate, mirror, tracking, videoOpacity = 1 }: SyncedAltVideoProps) {
  const media = useRef<HTMLDivElement>(null);
  const [offsetSec, setOffsetSec] = useState(source.offsetSec ?? 0);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const [clock, setClock] = useState<VideoClock | null>(null);
  const [failed, setFailed] = useState(false);
  const lastSeek = useRef(-Infinity);
  const { seconds: targetT, active, wait } = videoClipTime(source, currentTime, offsetSec);
  const shouldPlay = active && playing;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => { if (localUrl) URL.revokeObjectURL(localUrl); };
  }, [localUrl]);

  useEffect(() => {
    if (localUrl || !ytHostRef.current) return;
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
  }, [source.youtubeId, localUrl]);

  useEffect(() => {
    if (localUrl && videoRef.current) {
      const v = videoRef.current;
      v.playbackRate = rate;
      if (Math.abs(v.currentTime - targetT) > 0.35) {
        v.currentTime = targetT;
      }
      if (shouldPlay && v.paused) void v.play().catch(() => {});
      else if (!shouldPlay && !v.paused) v.pause();
      return;
    }
    if (!clock || localUrl || !active) return;
    const now = performance.now();
    const drift = Math.abs(clock.now() - targetT);
    // Give the player time to buffer before correcting ordinary playback drift again.
    if (drift > (shouldPlay ? 0.35 : 0.05) &&
        (!shouldPlay || now - lastSeek.current > 1500 || drift > 3)) {
      clock.seek(targetT);
      lastSeek.current = now;
    }
  }, [clock, targetT, active, shouldPlay, rate, localUrl]);

  useEffect(() => {
    if (!clock || localUrl) return;
    clock.setRate(rate);
    if (shouldPlay) clock.play();
    else clock.pause();
  }, [clock, shouldPlay, rate, localUrl]);

  const handlePopout = () => {
    if (localUrl && videoRef.current && "requestPictureInPicture" in videoRef.current) {
      void videoRef.current.requestPictureInPicture().catch(() => {});
      return;
    }
    const url = new URL(`https://www.youtube.com/embed/${source.youtubeId}`);
    url.searchParams.set("start", String(Math.floor(targetT)));
    if (source.clipEndSec) url.searchParams.set("end", String(source.clipEndSec));
    const popup = window.open("", "_blank", "width=960,height=540");
    if (!popup) return;
    popup.opener = null;
    popup.document.title = source.label;
    const frame = popup.document.createElement("iframe");
    frame.src = url.href;
    frame.allowFullscreen = true;
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    popup.document.body.append(frame);
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-divider bg-ink">
      <div className="flex items-center justify-between gap-2 border-b border-divider bg-surface px-2.5 py-1 text-xs">
        <span className="truncate font-medium text-fg">{source.label}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn btn-quiet px-1.5 py-0.5 text-[11px] tabular-nums"
            onClick={() => setOffsetSec((o) => Math.round((o - 0.1) * 1000) / 1000)}
            title="映像の位置を0.1秒戻す"
          >
            -0.1s
          </button>
          <span className="min-w-[3.5rem] text-center font-mono text-[11px] text-soft tabular-nums">
            {offsetSec >= 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
          </span>
          <button
            type="button"
            className="btn btn-quiet px-1.5 py-0.5 text-[11px] tabular-nums"
            onClick={() => setOffsetSec((o) => Math.round((o + 0.1) * 1000) / 1000)}
            title="映像の位置を0.1秒進める"
          >
            +0.1s
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setLocalUrl(URL.createObjectURL(f));
            }}
          />
          <button
            type="button"
            className="btn btn-quiet p-1"
            onClick={() => fileInputRef.current?.click()}
            title="YouTube の代わりに端末の MP4 を読み込む"
            aria-label="端末の動画を読み込む"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-quiet p-1"
            onClick={handlePopout}
            disabled={!active}
            title="別ウィンドウで開く / ピクチャーインピクチャー"
            aria-label="別ウィンドウで開く"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
        {failed && !localUrl && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black text-sm text-white">
            映像を読み込めません。別の映像を選択してください。
          </div>
        )}
        {!active && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black text-sm text-white">
            {wait ? `映像開始まであと${wait}秒` : "映像は終了しました"}
          </div>
        )}
        <div ref={media} className={`absolute inset-0 origin-top-left ${source.trackingFile ? "pointer-events-none" : ""}`} style={{ opacity: videoOpacity }}>
          {localUrl ? (
            <video
              ref={videoRef}
              src={localUrl}
              muted
              playsInline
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
            time={!shouldPlay ? targetT : localUrl ? videoRef.current?.currentTime ?? targetT : clock?.now() ?? targetT}
          />
        )}
      </div>
    </div>
  );
}
