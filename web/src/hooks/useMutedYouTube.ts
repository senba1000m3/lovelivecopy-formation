import { useEffect, useRef, useState } from "react";
import { createYouTubeClock, type VideoClock } from "../lib/videoClock";

export function useMutedYouTube(
  youtubeId: string | undefined, targetT: number, active: boolean, playing: boolean, rate: number,
  compensate = false,
) {
  const ytHostRef = useRef<HTMLDivElement>(null);
  const [player, setPlayer] = useState<{ id: string; clock: VideoClock } | null>(null);
  // Stop using the old clock in the same render that removes its iframe.
  const clock = player && player.id === youtubeId ? player.clock : null;
  const [failed, setFailed] = useState(false);
  const [inAd, setInAd] = useState(false);
  const lastSeek = useRef(-Infinity);
  const previousTarget = useRef<number | null>(null);
  const driftSince = useRef<number | null>(null);
  const correction = useRef(0);
  const shouldPlay = active && playing;

  useEffect(() => {
    setPlayer(null);
    setInAd(false);
    setFailed(false);
    previousTarget.current = null;
    lastSeek.current = -Infinity;
    driftSince.current = null;
    if (!youtubeId || !ytHostRef.current) return;
    let cancelled = false;
    let created: VideoClock | null = null;
    void createYouTubeClock({
      container: ytHostRef.current,
      videoId: youtubeId,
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
      setPlayer({ id: youtubeId, clock });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      created?.destroy();
    };
  }, [youtubeId]);

  useEffect(() => {
    if (!clock) return;
    correction.current = 0;
    clock.setRate(rate);
    if (shouldPlay) clock.play();
    else clock.pause();
  }, [clock, shouldPlay, rate, inAd]);

  useEffect(() => {
    const now = performance.now();
    const previous = previousTarget.current;
    previousTarget.current = targetT;
    const timelineJump = previous === null || targetT < previous - 0.1 || targetT > previous + 0.35;
    const immediate = !shouldPlay || timelineJump;
    if (!clock || !active) return;
    const error = targetT - clock.now();
    if (inAd) return;
    const drift = Math.abs(error);
    // Small changes to headphone compensation should not cause repeated buffering.
    if (compensate && shouldPlay && !timelineJump && drift < 0.45) {
      const next = drift > (correction.current ? 0.025 : 0.065) ? Math.sign(error) * 0.25 : 0;
      if (next !== correction.current && rate + next >= 0.25) {
        clock.setRate(rate + next);
        correction.current = next;
      }
      driftSince.current = null;
      return;
    }
    if (correction.current) {
      clock.setRate(rate);
      correction.current = 0;
    }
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
  }, [clock, inAd, targetT, active, shouldPlay, rate, compensate]);

  return { ytHostRef, clock, failed, inAd };
}
