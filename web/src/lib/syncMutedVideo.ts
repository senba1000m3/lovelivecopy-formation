export function syncMutedVideo(
  v: HTMLVideoElement, targetT: number, shouldPlay: boolean, rate: number,
  lastSeek: { current: number }, immediate: boolean,
) {
  const now = performance.now();
  const error = targetT - v.currentTime;
  // A compressed video may need longer than the requested delay to decode a seek.
  // During continuous playback, catch up without repeatedly flushing the decoder.
  const jump = Math.abs(error) > (!shouldPlay ? 0.008 : immediate ? 0.14 : 1);
  const correction = shouldPlay && !jump && Math.abs(error) > 0.012
    ? Math.max(-rate * 0.5, Math.min(rate * 0.5, error * 3))
    : 0;
  const speed = rate + correction;
  if (Math.abs(v.playbackRate - speed) > 0.003) v.playbackRate = speed;
  if (jump && (immediate || (!v.seeking && now - lastSeek.current > 1000))) {
    v.currentTime = targetT;
    lastSeek.current = now;
  }
  if (shouldPlay && v.paused) void v.play().catch(() => {});
  else if (!shouldPlay && !v.paused) v.pause();
}
