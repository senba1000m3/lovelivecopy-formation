import { useEffect, type RefObject, useState } from "react";
import type { SongVideoSource } from "../lib/songLoader";

type Result = SongVideoSource & { coverage: number };

export function AddVideo({ dialog, song, videos, saved, update }: {
  dialog: RefObject<HTMLDialogElement | null>;
  song: string;
  videos: SongVideoSource[];
  saved: SongVideoSource[];
  update: (items: SongVideoSource[], selected?: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result>();
  const [offline, setOffline] = useState(false);
  const [popup, setPopup] = useState<Window | null>(null);
  const local = "http://127.0.0.1:5173";
  const sameOrigin = location.origin === "http://127.0.0.1:18763";
  const canOpen = ["https://formation.kannkannna.com", "https://senba1000m3.github.io"].includes(location.origin);
  function receive(data: Result & { error?: string }) {
    setOffline(false);
    setError("");
    if (data.error) setError(data.error);
    else if (videos.some(v => v.id === data.id)) setError("この映像はすでに登録されています。");
    else setResult(data);
  }
  useEffect(() => {
    if (!popup) return;
    function message(e: MessageEvent) {
      if (e.origin !== local || e.source !== popup) return;
      if (e.data?.type === "formation:ready") {
        popup?.postMessage({ type: "formation:request", song, url }, local);
      } else if (e.data?.type === "formation:result") {
        receive(e.data.data);
        setPopup(null);
      }
    }
    window.addEventListener("message", message);
    const check = setInterval(() => { if (popup.closed) setPopup(null); }, 1000);
    return () => { clearInterval(check); window.removeEventListener("message", message); };
  }, [popup, song, url, videos]);
  function openLocal() {
    const win = window.open(local + "/sync.html#origin=" + encodeURIComponent(location.origin), "_blank", "popup,width=500,height=400");
    if (!win) setError("ポップアップを許可してください。");
    else setPopup(win);
  }
  async function analyze() {
    setOffline(false);
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const res = await fetch(sameOrigin ? "/api/sync" : "http://127.0.0.1:18762/sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ song, url }),
      });
      if (!res.headers.get("content-type")?.includes("application/json")) throw new Error();
      receive(await res.json());
    } catch {
      setOffline(true);
      setError(sameOrigin ? "解析を開始できません。StartFormation.cmd を再起動してください。" : canOpen
        ? "直接接続できません。ローカルネットワークへのアクセスを許可するか、同じPCで練習サイトと StartSync.cmd を起動して下のボタンを押してください。"
        : "解析サービスに接続できません。PCで StartSync.cmd を起動してください。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} aria-label="映像を追加" className="m-auto w-[min(92vw,26rem)] rounded-xl border border-edge bg-surface p-5 text-sm text-fg backdrop:bg-black/60">
      <form className="grid gap-3" onSubmit={e => { e.preventDefault(); if (!busy && !popup) void analyze(); }}>
        <div className="flex items-center justify-between"><strong>映像を追加</strong>
          <button type="button" onClick={() => dialog.current?.close()}>閉じる</button>
        </div>
        <p className="text-xs text-soft">{sameOrigin ? "このPCで音声を解析します。" : "PCで StartSync.cmd を起動してください。"}追加した映像はこのブラウザに保存されます。</p>
        <input aria-label="映像URL" required type="url" placeholder="YouTube / Bilibili URL" disabled={busy || !!popup}
          className="min-w-0 rounded border border-edge bg-raised p-2" value={url}
          onChange={e => { setUrl(e.target.value); setResult(undefined); setError(""); }} />
        <input aria-label="表示名" placeholder="表示名（任意）" maxLength={50} className="min-w-0 rounded border border-edge bg-raised p-2"
          value={label} onChange={e => setLabel(e.target.value)} />
        <button className="btn btn-secondary" disabled={busy || !!popup || !url.trim()}>{busy ? "音声を解析中…" : "自動同期"}</button>
        {error && <p role="alert">{error}</p>}
        {offline && canOpen && <button type="button" className="btn btn-secondary" onClick={openLocal} disabled={!!popup}>
          {popup ? "別窓で解析を確認してください" : "このPCで解析"}
        </button>}
        {result && <>
          <p>時間差 {result.offsetSec?.toFixed(3)} 秒 · 一致区間 {result.coverage}% · 切り替え {result.syncCuts?.length} 箇所</p>
          {result.bilibiliId && <p className="text-xs text-soft">連動再生には Bilibili 同期拡張機能が必要です。</p>}
          <button className="btn btn-secondary" type="button" onClick={() => {
            update([...saved, { ...result, label: label.trim() || result.id }], result.id);
            setLabel(""); setUrl(""); setResult(undefined); dialog.current?.close();
          }}>追加する</button>
        </>}
        {saved.map(v => <div key={v.id} className="flex justify-between gap-2">
          <span className="truncate">{v.label}</span>
          <button type="button" onClick={() => update(saved.filter(item => item.id !== v.id))}>削除</button>
        </div>)}
      </form>
    </dialog>
  );
}
