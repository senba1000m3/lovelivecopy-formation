export function syncMutedVideo(
  v: HTMLVideoElement, targetT: number, shouldPlay: boolean, rate: number,
  lastSeek: { current: number }, immediate: boolean,
) {
  const now = performance.now();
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
}
