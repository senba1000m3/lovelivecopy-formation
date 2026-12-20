import { drawLabels, type MemberLabel } from "./memberLabels";
import {
  COCO_SKELETON_EDGES,
  type DancerObservation,
  type FormationDocument,
  type Member,
  type Vec2,
} from "@shared/schema/formation.ts";
import { resolveMemberId } from "./formationLookup";
import { font, token, withAlpha } from "./theme";

export interface ContainRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OverlayGeometry {
  fit: ContainRect;
  mediaW: number;
  mediaH: number;
  mirror: boolean;
}

export interface OverlayState {
  doc: FormationDocument;
  dancers: DancerObservation[];
  memberById: Map<string, Member>;
  focusMemberId: string | null;
  selectedTrackId: number | null;
  estimates?: Map<number, (Vec2 | null)[]>;
  skeletonScale?: number;
}

export function computeContainRect(
  boxW: number,
  boxH: number,
  mediaW: number,
  mediaH: number,
): ContainRect {
  if (boxW <= 0 || boxH <= 0 || mediaW <= 0 || mediaH <= 0) {
    return { x: 0, y: 0, w: boxW, h: boxH };
  }
  const scale = Math.min(boxW / mediaW, boxH / mediaH);
  const w = mediaW * scale;
  const h = mediaH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export function makeMapper({ fit, mediaW, mediaH, mirror }: OverlayGeometry) {
  return {
    x: (px: number) =>
      mirror ? fit.x + fit.w - (px / mediaW) * fit.w : fit.x + (px / mediaW) * fit.w,
    y: (py: number) => fit.y + (py / mediaH) * fit.h,
  };
}

export function pickTrack(
  geometry: OverlayGeometry,
  dancers: DancerObservation[],
  clickX: number,
  clickY: number,
): number | null {
  const map = makeMapper(geometry);
  let closestTrack: number | null = null;
  let closestDist = 42;
  for (const dancer of dancers) {
    if (dancer.visible === false || dancer.occluded) continue;
    const cx = (map.x(dancer.bbox[0]) + map.x(dancer.bbox[2])) / 2;
    const cy = (map.y(dancer.bbox[1]) + map.y(dancer.bbox[3])) / 2;
    const dist = Math.hypot(clickX - cx, clickY - cy);
    if (dist < closestDist) {
      closestDist = dist;
      closestTrack = dancer.track_id;
    }
  }
  return closestTrack;
}

export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  geometry: OverlayGeometry,
  state: OverlayState,
  viewport = geometry.fit,
) {
  const { doc, dancers, memberById, focusMemberId, selectedTrackId, skeletonScale = 1 } = state;
  const { fit } = geometry;
  const x = Math.max(fit.x, viewport.x) + 3;
  const y = Math.max(fit.y, viewport.y) + 3;
  const bounds = {
    x, y,
    w: Math.min(fit.x + fit.w, viewport.x + viewport.w) - x - 3,
    h: Math.min(fit.y + fit.h, viewport.y + viewport.h) - y - 3,
  };
  if (bounds.w < 20 || bounds.h < 18) return [];
  const labels: MemberLabel[] = [];
  const map = makeMapper(geometry);

  for (const dancer of dancers) {
    if (dancer.visible === false) continue;
    const memberId = resolveMemberId(dancer, doc.track_member_map);
    const member = memberId ? memberById.get(memberId) : undefined;
    const color = member?.color ?? token("--color-mute");
    const isFocused = focusMemberId !== null && memberId === focusMemberId;
    const isDimmed = focusMemberId !== null && !isFocused;
    const isSelected = selectedTrackId === dancer.track_id;

    const [x1, y1, x2, y2] = dancer.bbox;
    const cx = map.x((x1 + x2) / 2);
    const estimate = dancer.occluded ? state.estimates?.get(dancer.track_id) : undefined;
    const head = estimate?.[0];
    const cy = map.y(head ? Math.min(y1, head[1] - 8) : y1);
    if (cx >= x - 3 && cx <= x + bounds.w + 3 && map.y(y2) >= y && cy <= y + bounds.h) {
      labels.push({
        trackId: dancer.track_id, x: cx, y: Math.max(y, cy), color,
        text: (member?.short_name ?? `#${dancer.track_id}`) + (dancer.occluded ? "（推定）" : ""),
        estimated: Boolean(dancer.occluded), dimmed: isDimmed, selected: isSelected,
      });
    }
    if (dancer.occluded) {
      if (!estimate) continue;
      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.13 : isFocused || isSelected ? 1 : 0.78;
      ctx.setLineDash([4, 3]);
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const [a, b] of COCO_SKELETON_EDGES) {
        const p = estimate[a], q = estimate[b];
        if (!p || !q) continue;
        ctx.moveTo(map.x(p[0]), map.y(p[1]));
        ctx.lineTo(map.x(q[0]), map.y(q[1]));
      }
      ctx.lineWidth = (isFocused ? 4 : 3.5) * skeletonScale;
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.stroke();
      ctx.lineWidth = Math.max(0.5, ctx.lineWidth - 1.5 * skeletonScale);
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.restore();
      continue;
    }

    ctx.save();
    ctx.globalAlpha = isDimmed ? 0.18 : isFocused ? 1 : 0.9;

    if (dancer.keypoints.length >= 17) {
      ctx.strokeStyle = color;
      ctx.lineWidth = (isFocused ? 2.6 : 1.7) * skeletonScale;
      ctx.lineCap = "round";
      for (const [aIdx, bIdx] of COCO_SKELETON_EDGES) {
        const kpA = dancer.keypoints[aIdx];
        const kpB = dancer.keypoints[bIdx];
        if (!kpA || !kpB || kpA[2] < 0.3 || kpB[2] < 0.3) continue;
        ctx.beginPath();
        ctx.moveTo(map.x(kpA[0]), map.y(kpA[1]));
        ctx.lineTo(map.x(kpB[0]), map.y(kpB[1]));
        ctx.stroke();
      }
      ctx.fillStyle = color;
      for (const kp of dancer.keypoints) {
        if (kp[2] < 0.3) continue;
        ctx.beginPath();
        ctx.arc(map.x(kp[0]), map.y(kp[1]), isFocused ? 3 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const fx = map.x(dancer.foot_uv[0]);
    const fy = map.y(dancer.foot_uv[1]);
    ctx.beginPath();
    ctx.arc(fx, fy, isSelected || isFocused ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (isSelected) {
      ctx.strokeStyle = token("--color-fg");
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (dancer.partial === true) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2.5, 2.5]);
      ctx.beginPath();
      ctx.arc(fx, fy, isSelected || isFocused ? 9 : 7.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(fx - 10, fy);
      ctx.lineTo(fx - 6, fy);
      ctx.moveTo(fx + 6, fy);
      ctx.lineTo(fx + 10, fy);
      ctx.stroke();
      if (dancer.anchor) {
        ctx.font = font(500, 10);
        const anchorW = ctx.measureText(dancer.anchor).width + 8;
        ctx.fillStyle = withAlpha(token("--color-ink"), 0.75);
        ctx.beginPath();
        ctx.roundRect(fx - anchorW / 2, fy + 10, anchorW, 13, 3);
        ctx.fill();
        ctx.fillStyle = withAlpha(token("--color-fg"), 0.85);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(dancer.anchor, fx, fy + 16.5);
      }
    }

    ctx.restore();
  }
  const heads = labels.map(l => ({ x: l.x - 10, y: l.y, w: 20, h: 22 }));
  return drawLabels(ctx, labels, bounds, true, heads);
}
