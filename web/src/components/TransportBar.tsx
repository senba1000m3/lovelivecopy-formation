import { useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SlidersHorizontal,
  X,
  Volume2,
} from "lucide-react";
import type { AudioGrid, MusicSegment } from "@shared/schema/formation.ts";
import { getMusicGridState, getSegmentStyle, LOOP_COUNTS, type LoopCount, type LoopRange } from "../lib/musicGrid";
import { MusicTimeline, type LoopMode } from "./MusicTimeline";

interface TransportBarProps {
  fullscreen?: boolean;
  firstViewport: HTMLElement | null;
  loading: boolean;
  audio: AudioGrid;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  metronomeEnabled: boolean;
  metronomeVolume: number;
  loopMode: LoopMode;
  loopCount: LoopCount;
  onChangeLoopCount: (count: LoopCount) => void;
  loopRange: LoopRange | null;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onSelectSegment: (segment: MusicSegment) => void;
  onToggleLoopBar: () => void;
  onToggleLoopSection: () => void;
  onNudgeBar: (deltaBars: number) => void;
  onToggleMetronome: () => void;
  onChangeMetronomeVolume: (volume: number) => void;
  onChangeRate: (rate: number) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1.0] as const;

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const centis = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export function TransportBar({
  fullscreen = false,
  firstViewport,
  loading,
  audio,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  metronomeEnabled,
  metronomeVolume,
  loopMode,
  loopCount,
  onChangeLoopCount,
  loopRange,
  onTogglePlay,
  onSeek,
  onSelectSegment,
  onToggleLoopBar,
  onToggleLoopSection,
  onNudgeBar,
  onToggleMetronome,
  onChangeMetronomeVolume,
  onChangeRate,
}: TransportBarProps) {
  const grid = getMusicGridState(audio, currentTime, duration);
  const sectionLabel = grid.currentSegment ? getSegmentStyle(grid.currentSegment.label).displayLabel : null;
  const hasSegments = (audio.segments?.length ?? 0) > 0;

  const [expanded, setExpanded] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const moved = useRef(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = panel.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const fit = () => {
      const origin = parent.getBoundingClientRect();
      const viewport = firstViewport?.getBoundingClientRect() ?? origin;
      const left = position?.left ?? viewport.left - origin.left + 12;
      const top = position?.top ?? viewport.top - origin.top + 12;
      el.style.left = `${Math.max(8, Math.min(left, parent.clientWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${Math.max(8, Math.min(top, parent.clientHeight - el.offsetHeight - 8))}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    observer.observe(parent);
    if (firstViewport) observer.observe(firstViewport);
    return () => observer.disconnect();
  }, [fullscreen, firstViewport, position, expanded]);
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="カウントループ" className="flex items-center rounded-md border border-edge">
        <button
          type="button"
          onClick={() => onNudgeBar(-1)}
          aria-label="8拍戻る"
          title="8拍戻る"
          className="btn btn-quiet px-1.5"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className={`flex self-stretch rounded-md border text-xs ${loopMode === "bar"
          ? "border-accent bg-accent-soft text-fg inset-ring inset-ring-accent"
          : "border-edge text-soft hover:bg-raised hover:text-fg"}`}>
          <button
            type="button"
            onClick={onToggleLoopBar}
            aria-pressed={loopMode === "bar"}
            className="flex items-center gap-1 rounded-l-md pl-2 pr-1 font-medium"
          >
            <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ループ
          </button>
          <select
            aria-label="ループの拍数"
            value={loopCount}
            onChange={(e) => onChangeLoopCount(Number(e.target.value) as LoopCount)}
            onPointerDown={(e) => { e.currentTarget.dataset.pointer = "true"; }}
            onBlur={(e) => { delete e.currentTarget.dataset.pointer; }}
            className="rounded-r-md border-0 bg-transparent px-1 tabular-nums data-[pointer=true]:outline-none"
          >
            {LOOP_COUNTS.map(count => <option className="bg-surface text-fg" key={count} value={count}>{count}</option>)}
          </select>
        </div>
        <button
          type="button"
          onClick={() => onNudgeBar(1)}
          aria-label="8拍進む"
          title="8拍進む"
          className="btn btn-quiet px-1.5"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div role="group" aria-label="再生速度" className="flex items-center rounded-md border border-edge">
        {SPEED_OPTIONS.map((rate) => (
          <button
            key={rate}
            type="button"
            onClick={() => onChangeRate(rate)}
            aria-pressed={Math.abs(playbackRate - rate) < 0.01}
            className="btn btn-quiet px-2.5 tabular-nums"
          >
            {rate === 1 ? "1.0×" : `${rate}×`}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onToggleLoopSection}
        disabled={loading || !hasSegments}
        hidden={fullscreen && !hasSegments}
        aria-pressed={loopMode === "section"}
        className="btn btn-secondary"
      >
        <Repeat className="h-4 w-4" aria-hidden="true" />
        区間ループ
      </button>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleMetronome}
          aria-pressed={metronomeEnabled}
          title="メトロノーム"
          className="btn btn-secondary"
        >
          メトロノーム
        </button>
        {metronomeEnabled && (
          <label className="flex items-center gap-1.5 text-xs text-mute" title={`メトロノーム音量 (${Math.round(metronomeVolume * 100)}%)`}>
            <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={metronomeVolume}
              onChange={(e) => onChangeMetronomeVolume(Number(e.target.value))}
              aria-label="メトロノーム音量"
              className="h-1.5 w-20 cursor-pointer accent-fg"
            />
          </label>
        )}
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <aside ref={panel} aria-label="再生設定" className="absolute left-2 top-2 z-30 flex flex-col items-start">
        <button type="button" aria-expanded={expanded} aria-controls="playback-panel"
          title="クリックで開閉・ドラッグで移動"
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0 || !panel.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            moved.current = false;
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY,
              left: panel.current.offsetLeft, top: panel.current.offsetTop };
          }}
          onPointerMove={e => {
            const start = drag.current;
            if (!start || start.id !== e.pointerId) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (!moved.current && Math.hypot(dx, dy) < 5) return;
            moved.current = true;
            setPosition({ left: start.left + dx, top: start.top + dy });
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onClick={e => {
            if (!moved.current || e.detail === 0) setExpanded(v => !v);
          }}
          className="btn btn-secondary flex touch-none select-none items-center gap-1 shadow-lg active:cursor-grabbing">
          {expanded ? <X size={16} /> : <SlidersHorizontal size={16} />}
          {expanded ? "閉じる" : "再生設定"}
        </button>
        <div id="playback-panel" hidden={!expanded}
          className="mt-2 max-h-[60dvh] w-[min(17rem,90vw)] overflow-auto rounded-xl border border-edge bg-surface p-3 shadow-xl">
          <div className="mb-3 text-xs text-soft tabular-nums">
            {formatTimecode(currentTime)} · {grid.countIn8}/8
            {loopRange && <div className="mt-1 text-accent">ループ {formatTimecode(loopRange.start)} – {formatTimecode(loopRange.end)}</div>}
          </div>
          {controls}
        </div>
      </aside>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      {loading ? (
        <div
          role="status"
          aria-label="Loading timeline"
          className="h-[75px] w-full rounded-md border border-line bg-surface max-sm:h-[99px] pointer-coarse:h-[99px]"
        />
      ) : (
        <MusicTimeline
          audio={audio}
          currentTime={currentTime}
          duration={duration}
          loopRange={loopRange}
          loopMode={loopMode}
          onSeek={onSeek}
          onSelectSegment={onSelectSegment}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={loading}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="btn btn-play shrink-0"
        >
          {isPlaying ? (
            <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5 translate-x-0.5 fill-current" aria-hidden="true" />
          )}
        </button>

        <div className="flex items-baseline gap-1.5 tabular-nums">
          <span className="text-base text-fg">{formatTimecode(loading ? 0 : currentTime)}</span>
          <span className="text-sm text-mute">/ {loading ? "--:--.--" : formatTimecode(duration)}</span>
        </div>

        <span className="order-last min-w-0 basis-full text-sm text-soft tabular-nums sm:order-none sm:flex-1 sm:basis-auto">
          {loading
            ? "Loading song"
            : `Bar ${grid.barNumber} · ${grid.countIn8}/8${sectionLabel ? ` · ${sectionLabel}` : ""}${grid.bpm > 0 ? ` · ${grid.bpm} BPM` : ""}`}
        </span>
      </div>

      {controls}
    </section>
  );
}
