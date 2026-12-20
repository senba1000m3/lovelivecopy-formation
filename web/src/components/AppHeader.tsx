import { useEffect, useRef, useState } from "react";
import { Check, Link2, Download, FileJson, FlaskConical, FolderOpen, Upload } from "lucide-react";
import { songPath, type SongManifestEntry } from "../lib/songLoader";

interface AppHeaderProps {
  title: string;
  subtitle: string;
  songs: SongManifestEntry[];
  songId: string | null;
  onSelectSong: (id: string) => void;
  onLoadVideo: () => void;
  onLoadJson: () => void;
  onDemo: () => void;
  onDownload: () => void;
}

function CopySongLink({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const url = new URL(songPath(id), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("曲のリンクをコピーしてください", url);
    }
  };
  const Icon = copied ? Check : Link2;
  return (
    <button type="button" className="btn btn-quiet gap-1.5 px-2 text-xs" onClick={copy}
      title="この曲のリンクをコピー" aria-label="この曲のリンクをコピー">
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span aria-live="polite">{copied ? "コピーしました" : "共有"}</span>
    </button>
  );
}

function splitSongTitle(title: string): { songName: string; version: string } {
  const match = /^「(.+)」(.*)$/.exec(title);
  if (!match) return { songName: title, version: "フル" };
  return { songName: match[1], version: match[2].trim() || "フル" };
}

export function AppHeader({
  title,
  subtitle,
  songs,
  songId,
  onSelectSong,
  onLoadVideo,
  onLoadJson,
  onDemo,
  onDownload,
}: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [group, setGroup] = useState("");
  const groups = [...new Set(songs.map(song => song.artist).filter(Boolean))];
  const choices = group ? songs.filter(song => song.artist === group) : songs;
  const activeSong = songs.find(song => song.id === songId) ?? null;
  const activeParts = activeSong ? splitSongTitle(activeSong.title) : null;
  const songNames = [...new Set(choices.map(song => splitSongTitle(song.title).songName))];
  const selectedSongName = activeParts && songNames.includes(activeParts.songName) ? activeParts.songName : "";
  const versionChoices = selectedSongName
    ? choices.filter(song => splitSongTitle(song.title).songName === selectedSongName)
    : [];
  const selected = versionChoices.some(song => song.id === songId) ? songId : "";

  useEffect(() => {
    const active = songs.find(song => song.id === songId);
    if (active) setGroup(previous => previous ? active.artist : "");
  }, [songId, songs]);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const items = [
    { label: "動画を開く（MP4）", icon: Upload, run: onLoadVideo },
    { label: "Load .json", icon: FileJson, run: onLoadJson },
    { label: "Demo", icon: FlaskConical, run: onDemo },
    { label: "Download formation.json", icon: Download, run: onDownload },
  ];

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
        <h1 className="truncate text-base font-semibold text-fg">{title}</h1>
        <span className="text-xs text-mute sm:truncate">{subtitle}</span>
      </div>

      {songs.length > 0 && (
        <div className="order-last flex w-full min-w-0 items-center gap-2 lg:order-none lg:w-auto">
          <select
            value={group}
            onChange={e => setGroup(e.target.value)}
            aria-label="グループ"
            title="グループで絞り込む"
            className="btn btn-secondary min-w-0 max-w-[42%] bg-ink px-2 text-left lg:max-w-44"
          >
            <option value="">すべてのグループ</option>
            {groups.map(artist => (
              <option key={artist} value={artist}>{artist}</option>
            ))}
          </select>
          <select
            value={selectedSongName}
            onChange={e => {
              const first = choices.find(song => splitSongTitle(song.title).songName === e.target.value);
              if (first) onSelectSong(first.id);
            }}
            aria-label="楽曲"
            className="btn btn-secondary min-w-0 flex-1 bg-ink px-2 text-left lg:w-auto lg:max-w-xs lg:flex-none"
          >
            {!selectedSongName && <option value="" disabled>楽曲を選択</option>}
            {songNames.map(name => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <select
            value={selected ?? ""}
            onChange={e => onSelectSong(e.target.value)}
            aria-label="バージョン"
            title="サイズ・バージョンを選択"
            className="btn btn-secondary min-w-0 max-w-[34%] bg-ink px-2 text-left lg:max-w-40"
          >
            {versionChoices.length === 0 && <option value="" disabled>バージョン</option>}
            {versionChoices.map(song => (
              <option key={song.id} value={song.id}>{splitSongTitle(song.title).version}</option>
            ))}
          </select>
        </div>
      )}

      {songId && <CopySongLink key={songId} id={songId} />}

      <div ref={menuRef} className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="ファイルと書き出し" title="ファイルと書き出し"
          className="btn btn-quiet px-0"
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-full z-40 mt-1.5 flex w-60 flex-col rounded-lg border border-edge bg-surface p-1 shadow-xl shadow-black/50">
            {items.map(({ label, icon: Icon, run }) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  triggerRef.current?.focus();
                  run();
                }}
                className="btn btn-quiet justify-start gap-2.5 text-left"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
