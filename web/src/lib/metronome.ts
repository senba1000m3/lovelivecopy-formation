import type { AudioGrid } from "@shared/schema/formation.ts";
import { getMusicGridState } from "./musicGrid";

export class MetronomeEngine {
  private ctx: AudioContext | null = null;
  private lastBeatTime = -Infinity;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public prime(): void {
    this.ensureContext();
  }

  public reset(): void {
    this.lastBeatTime = -Infinity;
  }

  public triggerClick(isDownbeat: boolean, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const durationSec = isDownbeat ? 0.055 : 0.042;
    const freq = isDownbeat ? 1320 : 880;
    const peakGain = Math.max(
      0.02,
      Math.min(1.8, volume * (isDownbeat ? 1.8 : 1.15)),
    );

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(peakGain, now + 0.002);
    master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    master.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, now);
    osc1.frequency.exponentialRampToValueAtTime(freq * 0.78, now + durationSec);
    osc1.connect(master);

    const osc2 = ctx.createOscillator();
    const harmGain = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, now);
    harmGain.gain.setValueAtTime(0.45, now);
    osc2.connect(harmGain);
    harmGain.connect(master);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + durationSec + 0.005);
    osc2.stop(now + durationSec + 0.005);
  }

  public checkAndTrigger(
    prevTime: number,
    nextTime: number,
    audio: AudioGrid,
    duration: number,
    enabled: boolean,
    muted: boolean,
    volume: number,
  ): void {
    if (!enabled || muted || volume <= 0.001) return;
    const delta = nextTime - prevTime;
    if (delta <= 0 || delta > 0.6) return;

    const beats = audio.beats;
    if (beats && beats.length > 0) {
      let lo = 0;
      let hi = beats.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (beats[mid] <= prevTime) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }

      for (let i = lo; i < beats.length; i++) {
        const beatT = beats[i];
        if (beatT > nextTime) break;
        if (beatT <= prevTime) continue;
        if (Math.abs(beatT - this.lastBeatTime) < 0.02) continue;

        this.lastBeatTime = beatT;
        const state = getMusicGridState(audio, beatT + 0.005, duration);
        this.triggerClick(state.isDownbeat, volume);
      }
      return;
    }

    // Fallback: synthesize uniform beats from BPM if beats array is empty
    const bpm = audio.bpm > 0 ? audio.bpm : 120;
    const step = 60 / bpm;
    const offset = audio.downbeat_offset_sec || 0;
    const firstIdx = Math.floor((prevTime - offset) / step) + 1;
    const lastIdx = Math.floor((nextTime - offset) / step);
    for (let idx = Math.max(0, firstIdx); idx <= lastIdx; idx++) {
      const beatT = offset + idx * step;
      if (beatT <= prevTime || beatT > nextTime) continue;
      if (Math.abs(beatT - this.lastBeatTime) < 0.02) continue;
      this.lastBeatTime = beatT;
      this.triggerClick(idx % 8 === 0, volume);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
