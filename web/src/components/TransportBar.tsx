import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Volume2,
} from "lucide-react";
import type { AudioGrid, MusicSegment } from "@shared/schema/formation.ts";
import { getMusicGridState, getSegmentStyle, LOOP_COUNTS, type LoopCount, type LoopRange } from "../lib/musicGrid";
import { MusicTimeline, type LoopMode } from "./MusicTimeline";

interface TransportBarProps {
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

        <div role="group" aria-label="Playback speed" className="flex items-center rounded-md border border-edge">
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
          aria-pressed={loopMode === "section"}
          className="btn btn-secondary"
        >
          <Repeat className="h-4 w-4" aria-hidden="true" />
          Loop section
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMetronome}
            aria-pressed={metronomeEnabled}
            title="Toggle beat metronome"
            className="btn btn-secondary"
          >
            Metronome
          </button>
          {metronomeEnabled && (
            <label className="flex items-center gap-1.5 text-xs text-mute" title={`Metronome volume (${Math.round(metronomeVolume * 100)}%)`}>
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={metronomeVolume}
                onChange={(e) => onChangeMetronomeVolume(Number(e.target.value))}
                aria-label="Metronome volume"
                className="h-1.5 w-20 cursor-pointer accent-fg"
              />
            </label>
          )}
        </div>
      </div>
    </section>
  );
}
