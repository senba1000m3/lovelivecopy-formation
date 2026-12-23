import { useEffect, useMemo, useRef } from "react";
import type { DancerObservation, FormationDocument, Member } from "@shared/schema/formation.ts";
import { followTransform, viewRect, type CropPath } from "../lib/cropPath";
import { estimateMotion } from "../lib/estimateMotion";
import { labelAt, type LabelBox } from "../lib/memberLabels";
import { computeContainRect, drawOverlay, pickTrack, type OverlayGeometry } from "../lib/videoOverlay";

interface SkeletonStageProps {
  doc: FormationDocument;
  dancers: DancerObservation[];
  memberById: Map<string, Member>;
  focusMemberId: string | null;
  selectedTrackId: number | null;
  mirror: boolean;
  motionEnabled?: boolean;
  skeletonOpacity?: number;
  skeletonScale?: number;
  silhouetteMode?: boolean;
  backShade?: boolean;
  timeSec: number;
  followPath: CropPath | null;
  onSelectTrack: (trackId: number | null) => void;
  className?: string;
}

export function SkeletonStage({
  doc,
  dancers,
  memberById,
  focusMemberId,
  selectedTrackId,
  mirror,
  motionEnabled = false,
  skeletonOpacity = 1,
  skeletonScale = 1,
  silhouetteMode = false,
  backShade = true,
  timeSec,
  followPath,
  onSelectTrack,
  className = "",
}: SkeletonStageProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelBoxes = useRef<LabelBox[]>([]);

  const visibleDancers = useMemo(() => {
    if (!focusMemberId) return dancers;
    return dancers.filter((d) => {
      const mid = d.member_id ?? doc.track_member_map[String(d.track_id)] ?? null;
      return mid === focusMemberId;
    });
  }, [dancers, doc.track_member_map, focusMemberId]);

  const estimates = useMemo(
    () => (motionEnabled ? estimateMotion(doc, dancers, timeSec) : undefined),
    [doc, dancers, motionEnabled, timeSec],
  );

  const geometryAt = (rect: { width: number; height: number }): OverlayGeometry => {
    const mediaW = doc.video.width || 1280;
    const mediaH = doc.video.height || 720;
    const fit = computeContainRect(rect.width, rect.height, mediaW, mediaH);
    if (!followPath) return { fit, mediaW, mediaH, mirror };
    const fps = doc.video.fps || 30;
    const frame = (timeSec - (doc.frames[0]?.t ?? 0)) * fps;
    const zoom = followTransform(viewRect(followPath, frame, mediaW, mediaH), mediaW, mediaH, fit, mirror);
    return { fit: zoom.fit, mediaW, mediaH, mirror };
  };

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const draw = () => {
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      const geometry = geometryAt(rect);
      labelBoxes.current = drawOverlay(
        ctx,
        geometry,
        {
          doc,
          dancers: visibleDancers,
          memberById,
          focusMemberId,
          selectedTrackId,
          estimates,
          skeletonOpacity,
          skeletonScale,
          silhouetteMode,
          backShade,
        },
        { x: 0, y: 0, w: rect.width, h: rect.height },
      );
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [doc, visibleDancers, memberById, focusMemberId, selectedTrackId, estimates, silhouetteMode, backShade, skeletonOpacity, skeletonScale, mirror, followPath, timeSec]);

  return (
    <div ref={boxRef} className={`relative h-full w-full overflow-hidden bg-black ${className}`}>
      <canvas
        ref={canvasRef}
        aria-label="骨格のみ表示"
        className="h-full w-full cursor-crosshair"
        onClick={(e) => {
          const box = boxRef.current;
          if (!box) return;
          const rect = box.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const track = labelAt(labelBoxes.current, x, y) ?? pickTrack(geometryAt(rect), visibleDancers, x, y);
          onSelectTrack(track);
        }}
      />
      {focusMemberId && visibleDancers.length === 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-mute">
          選択中のメンバーはこのフレームに表示されていません
        </div>
      )}
    </div>
  );
}
