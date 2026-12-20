import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { FormationDocument, Member } from "@shared/schema/formation.ts";
import { buildCropPath, followTransform, viewRect } from "../lib/cropPath";
import { estimateMotion } from "../lib/estimateMotion";
import { interpolateDancersAtTime } from "../lib/formationLookup";
import { labelAt } from "../lib/memberLabels";
import { baseUrl, expandCompactSong, isCompactSong } from "../lib/songLoader";
import { computeContainRect, drawOverlay, pickTrack } from "../lib/videoOverlay";

export interface TrackingOptions {
  memberById: Map<string, Member>;
  focusMemberId: string | null;
  selectedTrackId: number | null;
  showOverlay: boolean;
  motionEnabled?: boolean;
  follow: boolean;
  skeletonScale?: number;
  onSelectTrack: (id: number | null) => void;
}

interface Props {
  file: string;
  media: RefObject<HTMLDivElement | null>;
  time: number;
  mirror: boolean;
  options: TrackingOptions;
}

export function ReferenceOverlay({ file, media, time, mirror, options }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<FormationDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const { focusMemberId, follow, showOverlay, motionEnabled = false } = options;
  useEffect(() => {
    const controller = new AbortController();
    void fetch(baseUrl(file), { signal: controller.signal }).then(res => res.json()).then(data => {
      if (!isCompactSong(data)) throw new Error("Invalid tracking file");
      setDoc(expandCompactSong(data));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [file]);

  const path = useMemo(() => doc && follow && focusMemberId
    ? buildCropPath(doc, focusMemberId) : null, [doc, follow, focusMemberId]);
  const draw = useRef(() => {});
  draw.current = () => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!doc || !el || !ctx || !media.current) return;
    const { width: mediaW, height: mediaH, fps } = doc.video;
    const { width: w, height: h } = el.getBoundingClientRect();
    if (!w || !h) return;
    const scale = window.devicePixelRatio || 1;
    if (el.width !== Math.round(w * scale)) el.width = Math.round(w * scale);
    if (el.height !== Math.round(h * scale)) el.height = Math.round(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const fit = computeContainRect(w, h, mediaW, mediaH);
    const zoom = path ? followTransform(viewRect(path, time * fps, mediaW, mediaH),
      mediaW, mediaH, fit, mirror) : null;
    media.current.style.transform = zoom ? `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.k})` : "";
    if (!showOverlay) return;
    const geometry = { fit: zoom?.fit ?? fit, mediaW, mediaH, mirror };
    const dancers = interpolateDancersAtTime(doc, time);
    const estimates = motionEnabled ? estimateMotion(doc, dancers, time) : undefined;
    const labels = drawOverlay(ctx, geometry, { doc, dancers, ...options, estimates }, { x: 0, y: 0, w, h });
    el.onclick = e => {
      const { offsetX: x, offsetY: y } = e;
      options.onSelectTrack(labelAt(labels, x, y) ?? pickTrack(geometry, dancers, x, y));
    };
  };
  useEffect(() => { draw.current(); });
  useEffect(() => {
    const observer = new ResizeObserver(() => draw.current());
    if (canvas.current) observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  if (failed) return <span className="absolute left-2 top-2 text-white">追跡データを読み込めません</span>;
  return (
    <canvas ref={canvas} aria-label="メンバー追跡" className="absolute inset-0 z-10 h-full w-full cursor-crosshair"
      style={{ pointerEvents: showOverlay ? "auto" : "none" }} />
  );
}
