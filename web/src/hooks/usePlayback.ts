import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioGrid, MusicSegment } from "@shared/schema/formation.ts";
import type { LoopMode } from "../components/MusicTimeline";
import { MetronomeEngine } from "../lib/metronome";
import {
  getCurrentSegment,
  getCountLoopRange,
  LOOP_COUNTS,
  type LoopCount,
  type LoopRange,
} from "../lib/musicGrid";
import type { VideoClock, VideoClockHandlers } from "../lib/videoClock";

const VOLUME_STORAGE_KEY = "ikizulive:volume";
const MUTED_STORAGE_KEY = "ikizulive:muted";
const RATE_STORAGE_KEY = "ikizulive:rate";
const LOOP_COUNT_STORAGE_KEY = "ikizulive:loopCount";
const METRONOME_VOLUME_STORAGE_KEY = "ikizulive:metronomeVolume";
const DEFAULT_VOLUME = 0.35;
const DEFAULT_METRONOME_VOLUME = 0.6;

function readInitialMetronomeVolume(): number {
  try {
    const raw = localStorage.getItem(METRONOME_VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_METRONOME_VOLUME;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
  } catch {
  }
  return DEFAULT_METRONOME_VOLUME;
}

function readInitialRate(): number {
  try {
    const raw = localStorage.getItem(RATE_STORAGE_KEY);
    if (raw === null) return 1;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 2) return parsed;
  } catch {
  }
  return 1;
}

function readInitialLoopCount(): LoopCount {
  try {
    const raw = Number(localStorage.getItem(LOOP_COUNT_STORAGE_KEY));
    if (LOOP_COUNTS.includes(raw as LoopCount)) return raw as LoopCount;
  } catch {
  }
  return 8;
}

function readInitialVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
  } catch {
  }
  return DEFAULT_VOLUME;
}

function readInitialMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function playbackDuration(docDuration: number, mediaDuration: number, trimEndSec?: number) {
  return trimEndSec && trimEndSec > 0
    ? Math.min(trimEndSec, docDuration || trimEndSec)
    : Math.max(docDuration, mediaDuration, 0.1);
}

export function usePlayback(audio: AudioGrid, docDuration: number, locked = false, trimEndSec?: number) {
  const [clock, setClock] = useState<VideoClock | null>(null);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(readInitialRate);
  const [volume, setVolume] = useState(readInitialVolume);
  const [muted, setMuted] = useState(readInitialMuted);
  const [loopMode, setLoopMode] = useState<LoopMode>("none");
  const [loopCount, setLoopCount] = useState<LoopCount>(readInitialLoopCount);
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [metronomeVolume, setMetronomeVolume] = useState(readInitialMetronomeVolume);

  const clockRef = useRef<VideoClock | null>(null);
  const loopRangeRef = useRef<LoopRange | null>(null);
  loopRangeRef.current = loopMode !== "none" ? loopRange : null;
  const metronomeRef = useRef<MetronomeEngine | null>(null);
  if (!metronomeRef.current) metronomeRef.current = new MetronomeEngine();
  const prevPlayTimeRef = useRef(0);
  const lastSeekStampRef = useRef(0);

  const duration = playbackDuration(docDuration, mediaDuration, trimEndSec);
  const stopAt = docDuration > 0 ? Math.min(docDuration, duration) : duration;

  const clockHandlers = useMemo<Omit<VideoClockHandlers, "onError">>(
    () => ({
      onPlayingChange: setIsPlaying,
      onEnded: () => setIsPlaying(false),
      onDuration: (d) => {
        if (Number.isFinite(d) && d > 0) setMediaDuration(d);
      },
    }),
    [],
  );

  const bindClock = useCallback((next: VideoClock | null) => {
    clockRef.current = next;
    setClock(next);
  }, []);

  useEffect(() => {
    const metronome = metronomeRef.current;
    return () => metronome?.dispose();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(RATE_STORAGE_KEY, String(playbackRate));
    } catch {
    }
    clock?.setRate(playbackRate);
  }, [clock, playbackRate]);

  useEffect(() => {
    try {
      localStorage.setItem(LOOP_COUNT_STORAGE_KEY, String(loopCount));
    } catch {
    }
  }, [loopCount]);

  useEffect(() => {
    try {
      localStorage.setItem(METRONOME_VOLUME_STORAGE_KEY, String(metronomeVolume));
    } catch {
    }
  }, [metronomeVolume]);

  useEffect(() => {
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
      localStorage.setItem(MUTED_STORAGE_KEY, String(muted));
    } catch {
    }
    clock?.setVolume(volume);
    clock?.setMuted(muted);
  }, [clock, muted, volume]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    if (clock) {
      const tick = () => {
        const activeLoop = loopRangeRef.current;
        const t = clock.now();
        if (activeLoop && t >= activeLoop.end) {
          clock.seek(activeLoop.start);
          setCurrentTime(activeLoop.start);
        } else if (t >= stopAt) {
          clock.pause();
          clock.seek(stopAt);
          setCurrentTime(stopAt);
          setIsPlaying(false);
          return;
        } else {
          setCurrentTime(t);
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    let lastTs = performance.now();
    const tickDemo = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + dt * playbackRate;
        const activeLoop = loopRangeRef.current;
        if (activeLoop && next >= activeLoop.end) return activeLoop.start;
        return next >= duration ? next % duration : next;
      });
      rafId = requestAnimationFrame(tickDemo);
    };
    rafId = requestAnimationFrame(tickDemo);
    return () => cancelAnimationFrame(rafId);
  }, [clock, duration, isPlaying, playbackRate, stopAt]);

  useEffect(() => {
    if (!isPlaying) {
      prevPlayTimeRef.current = currentTime;
      return;
    }
    if (performance.now() - lastSeekStampRef.current < 40) {
      prevPlayTimeRef.current = currentTime - 1e-4;
    }
    let prev = prevPlayTimeRef.current;
    if (currentTime < prev) {
      prev = currentTime - 1e-4;
      metronomeRef.current?.reset();
    }
    prevPlayTimeRef.current = currentTime;
    metronomeRef.current?.checkAndTrigger(
      prev,
      currentTime,
      audio,
      duration,
      metronomeEnabled,
      muted,
      metronomeVolume,
    );
  }, [audio, currentTime, duration, isPlaying, metronomeEnabled, metronomeVolume, muted]);

  const togglePlay = useCallback(() => {
    if (metronomeEnabled) metronomeRef.current?.prime();
    if (clock) {
      if (isPlaying) {
        clock.pause();
        setIsPlaying(false);
      } else {
        const restart = currentTime >= stopAt;
        if (restart) {
          clock.seek(0);
          setCurrentTime(0);
        }
        prevPlayTimeRef.current = (restart ? 0 : currentTime) - 1e-4;
        clock.play();
        setIsPlaying(true);
      }
      return;
    }
    setIsPlaying((prev) => {
      if (!prev) lastSeekStampRef.current = performance.now();
      return !prev;
    });
  }, [clock, currentTime, isPlaying, metronomeEnabled, stopAt]);

  const toggleMute = useCallback(() => setMuted((prev) => !prev), []);

  const changeVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolume(clamped);
    if (clamped > 0) setMuted(false);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName)) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!locked) togglePlay();
      } else if (e.code === "KeyM") {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [locked, toggleMute, togglePlay]);

  const seek = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(duration, t));
      lastSeekStampRef.current = performance.now();
      prevPlayTimeRef.current = clamped;
      metronomeRef.current?.reset();
      setCurrentTime(clamped);
      clock?.seek(clamped);
    },
    [clock, duration],
  );

  const selectSegment = useCallback(
    (seg: MusicSegment) => {
      seek(seg.start);
      if (loopMode === "section") {
        setLoopRange({
          start: seg.start,
          end: Math.min(duration, Math.max(seg.start + 0.1, seg.end)),
        });
      }
    },
    [duration, loopMode, seek],
  );

  const toggleLoopBar = useCallback(() => {
    if (loopMode === "bar") {
      setLoopMode("none");
      setLoopRange(null);
      return;
    }
    setLoopMode("bar");
    setLoopRange(getCountLoopRange(audio, currentTime, duration, loopCount));
  }, [audio, currentTime, duration, loopMode, loopCount]);

  const changeLoopCount = (count: LoopCount) => {
    setLoopCount(count);
    if (loopMode !== "bar" || !loopRange) return;
    const next = getCountLoopRange(audio, loopRange.start, duration, count);
    setLoopRange(next);
    if (currentTime >= next.end) seek(next.start);
  };

  const toggleLoopSection = useCallback(() => {
    if (loopMode === "section") {
      setLoopMode("none");
      setLoopRange(null);
      return;
    }
    const seg = getCurrentSegment(audio, currentTime) ?? audio.segments?.[0] ?? null;
    if (!seg) return;
    setLoopMode("section");
    setLoopRange({
      start: seg.start,
      end: Math.min(duration, Math.max(seg.start + 0.1, seg.end)),
    });
  }, [audio, currentTime, duration, loopMode]);

  const nudgeBar = useCallback(
    (deltaBars: number) => {
      const base = loopMode === "bar" && loopRange ? loopRange.start : currentTime;
      const nextRange = getCountLoopRange(audio, base, duration, loopCount, deltaBars);
      if (loopMode === "bar") setLoopRange(nextRange);
      seek(nextRange.start);
    },
    [audio, currentTime, duration, loopMode, loopRange, loopCount, seek],
  );

  const toggleMetronome = useCallback(() => {
    setMetronomeEnabled((prev) => {
      if (!prev) {
        metronomeRef.current?.prime();
        metronomeRef.current?.triggerClick(true, metronomeVolume);
      }
      return !prev;
    });
  }, [metronomeVolume]);

  const changeMetronomeVolume = useCallback((next: number) => {
    const clamped = Math.min(1, Math.max(0, next));
    setMetronomeVolume(clamped);
  }, []);

  const clearLoop = useCallback(() => {
    setLoopMode("none");
    setLoopRange(null);
  }, []);

  const resetSource = useCallback((playing: boolean) => {
    setMediaDuration(0);
    setCurrentTime(0);
    setIsPlaying(playing);
  }, []);

  const getTime = useCallback(() => Math.min(duration, clockRef.current?.now() ?? 0), [duration]);

  return {
    clock,
    clockRef,
    clockHandlers,
    bindClock,
    getTime,
    duration,
    isPlaying,
    currentTime,
    playbackRate,
    volume,
    muted,
    loopMode,
    loopCount,
    changeLoopCount,
    loopRange,
    metronomeEnabled,
    metronomeVolume,
    setPlaybackRate,
    togglePlay,
    toggleMute,
    changeVolume,
    seek,
    selectSegment,
    toggleLoopBar,
    toggleLoopSection,
    nudgeBar,
    toggleMetronome,
    changeMetronomeVolume,
    clearLoop,
    resetSource,
  };
}
