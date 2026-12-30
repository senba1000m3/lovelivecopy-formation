import { useEffect, useRef, useState } from "react";
import { baseUrl } from "../lib/songLoader";

interface Props {
  initialMs: number;
  canDelay: boolean;
  onApply: (ms: number) => void;
  onClose: () => void;
}

export function SyncTest({ initialMs, canDelay, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [ms, setMs] = useState(initialMs);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = dialog.current!;
    const sound = audio.current!;
    el.showModal();
    return () => { sound.pause(); };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      // The one-second sample clicks at 250 ms. Follow its media clock across loops.
      const phase = (audio.current!.currentTime + 1.75 - ms / 1000) % 1;
      const ball = dot.current!;
      ball.style.transform = `translateY(${-72 * 4 * phase * (1 - phase)}px)`;
      ball.style.backgroundColor = phase < 0.08 ? "#fff" : "#fbbf24";
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ms, playing]);

  return (
    <dialog ref={dialog} onClose={onClose} aria-label="同期テスト"
      className="m-auto w-[min(92vw,23rem)] rounded-xl border border-edge bg-surface p-5 text-fg backdrop:bg-black/70">
      <audio ref={audio} src={baseUrl("sync-click.wav")} loop
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <h2 className="mb-2 font-semibold">同期テスト</h2>
      <p className="text-sm text-soft">ボールが線に触れる瞬間と、音が鳴るタイミングを合わせてください。</p>
      <div className="my-4 flex h-28 items-end justify-center rounded-lg bg-black/40 pb-3" aria-hidden="true">
        <div className="flex w-32 justify-center border-b-2 border-amber-400">
          <div ref={dot} className="h-5 w-5 rounded-full bg-amber-400" />
        </div>
      </div>
      <button type="button" className="btn btn-secondary w-full" onClick={() => {
        const sound = audio.current!;
        if (!sound.paused) return sound.pause();
        setFailed(false);
        void sound.play().catch(() => setFailed(true));
      }}>{playing ? "テスト停止" : "テスト開始"}</button>
      {failed && <p role="alert">テスト音を再生できませんでした。</p>}
      <div className="mt-5 flex items-center justify-between text-sm">
        <label htmlFor="test-delay">音ズレ補正</label>
        <output className="font-mono text-amber-400">{ms} ms</output>
      </div>
      <input id="test-delay" className="my-2 w-full accent-amber-400" type="range"
        min={0} max={500} step={10} value={ms} onChange={e => setMs(Number(e.target.value))} />
      <p className="text-xs text-soft">音が遅ければ右へ、早ければ左へ。</p>
      {!canDelay && <p className="mt-2 text-xs text-soft">保存した補正値は主映像がMP4のときに適用されます。</p>}
      <div className="mt-5 flex items-center gap-2 text-sm">
        <button type="button" className="mr-auto text-mute" onClick={() => setMs(0)}>リセット</button>
        <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>キャンセル</button>
        <button type="button" className="btn bg-amber-400 text-black" onClick={() => {
          onApply(ms);
          dialog.current?.close();
        }}>保存</button>
      </div>
    </dialog>
  );
}
