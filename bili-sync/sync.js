const sites = new Set(["https://formation.kannkannna.com", "https://senba1000m3.github.io",
  "http://localhost:5173", "http://127.0.0.1:5173"]);
let pending = false;
window.addEventListener("message", event => {
  if (event.source !== parent || !sites.has(event.origin) || event.data?.type !== "formation:sync") return;
  const { time, rate, playing } = event.data;
  if (!Number.isFinite(time) || time < 0 || ![0.5, 0.75, 1, 1.25, 1.5, 2].includes(rate)) return;
  const video = document.querySelector("video");
  if (!video || !video.readyState) return;
  const send = status => parent.postMessage({ type: "formation:status", status }, event.origin);
  video.muted = true;
  if (video.playbackRate !== rate) video.playbackRate = rate;
  const drift = Math.abs(video.currentTime - time);
  if (!video.seeking && drift > (playing ? 0.18 : 0.035)) video.currentTime = time;
  if (!playing && !video.paused) video.pause();
  if (playing && video.paused && !pending) {
    pending = true;
    video.play().catch(() => send("blocked")).finally(() => { pending = false; });
  }
  send(video.seeking || (playing && video.paused) ? "waiting" : "ready");
});
