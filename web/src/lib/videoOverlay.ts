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
  skeletonOpacity?: number;
  skeletonScale?: number;
  silhouetteMode?: boolean;
  backShade?: boolean;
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

function isFacingBack(dancer: DancerObservation): boolean {
  if (dancer.facingBack !== undefined) return dancer.facingBack;
  if (dancer.occluded) return false;
  const kps = dancer.keypoints;
  if (kps.length < 7) return false;
  const ls = kps[5];
  const rs = kps[6];
  if (!ls || !rs || ls[2] < 0.3 || rs[2] < 0.3) return false;
  const shoulderDx = ls[0] - rs[0];
  const shoulderSpan = Math.hypot(shoulderDx, ls[1] - rs[1]);
  if (shoulderSpan < 8) return false;
  const nose = kps[0];
  const faceHidden = !nose || nose[2] < 0.3;
  return shoulderDx < -shoulderSpan * 0.25 || (shoulderDx < 0 && faceHidden);
}

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "rgba(0,0,0,0.85)";
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor);
  return `rgb(${r}, ${g}, ${b})`;
}

function drawBodySilhouette(
  ctx: CanvasRenderingContext2D,
  pts: (Vec2 | null)[],
  color: string,
  scale: number,
  bodyH: number,
  facingBack = false,
) {
  const ls = pts[5], rs = pts[6], lh = pts[11], rh = pts[12];
  const shoulderW = ls && rs ? Math.hypot(rs[0] - ls[0], rs[1] - ls[1]) : bodyH * 0.22;
  const unit = Math.max(5, Math.min(bodyH * 0.065, shoulderW * 0.28)) * Math.max(0.6, Math.min(2.2, scale));
  const outline = Math.max(3, unit * 0.45);

  const headCenter = (): Vec2 | null => {
    const le = pts[3], re = pts[4], nose = pts[0];
    if (le && re) return [(le[0] + re[0]) / 2, (le[1] + re[1]) / 2 - unit * 0.15];
    if (nose) return [nose[0], nose[1] - unit * 0.15];
    return null;
  };
  const hc = headCenter();
  const neck: Vec2 | null = ls && rs ? [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2] : null;

  const drawPass = (strokeColor: string, fillColor: string, extraW: number) => {
    const capsule = (a: Vec2 | null, b: Vec2 | null, width: number) => {
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineWidth = width + extraW;
      ctx.lineCap = "round";
      ctx.stroke();
    };

    ctx.fillStyle = fillColor;
    ctx.strokeStyle = strokeColor;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (ls && rs && lh && rh) {
      ctx.beginPath();
      ctx.moveTo(ls[0], ls[1]);
      ctx.lineTo(rs[0], rs[1]);
      ctx.lineTo(rh[0], rh[1]);
      ctx.lineTo(lh[0], lh[1]);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = unit * 0.75 + extraW;
      ctx.stroke();
    }

    if (hc) {
      ctx.beginPath();
      ctx.arc(hc[0], hc[1], unit * 0.95 + extraW * 0.5, 0, Math.PI * 2);
      ctx.fill();
      if (neck) capsule(hc, neck, unit * 0.55);
    }

    capsule(pts[5], pts[7], unit * 0.72);
    capsule(pts[7], pts[9], unit * 0.58);
    capsule(pts[6], pts[8], unit * 0.72);
    capsule(pts[8], pts[10], unit * 0.58);
    capsule(pts[11], pts[13], unit * 0.95);
    capsule(pts[13], pts[15], unit * 0.72);
    capsule(pts[12], pts[14], unit * 0.95);
    capsule(pts[14], pts[16], unit * 0.72);
  };

  ctx.save();
  const borderColor = darkenHex(color, facingBack ? 0.22 : 0.42);
  const fillColor = facingBack ? darkenHex(color, 0.46) : color;
  drawPass(borderColor, borderColor, outline * 2);
  drawPass(fillColor, fillColor, 0);
  ctx.restore();
}

export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  geometry: OverlayGeometry,
  state: OverlayState,
  viewport = geometry.fit,
) {
  const { doc, dancers, memberById, focusMemberId, selectedTrackId, skeletonOpacity = 1, skeletonScale = 1, silhouetteMode = false, backShade = true } = state;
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
    if (dancer.visible === false || dancer.outOfShot) continue;
    const memberId = resolveMemberId(dancer, doc.track_member_map);
    const member = memberId ? memberById.get(memberId) : undefined;
    const color = member?.color ?? token("--color-mute");
    const isFocused = focusMemberId !== null && memberId === focusMemberId;
    const isDimmed = focusMemberId !== null && !isFocused;
    const isSelected = selectedTrackId === dancer.track_id;

    const [x1, y1, x2, y2] = dancer.bbox;
    const cx = map.x((x1 + x2) / 2);
    const estimate = state.estimates?.get(dancer.track_id);
    const head = estimate?.[0];
    const cy = map.y(head ? Math.min(y1, head[1] - 8) : y1);
    const facingBack = backShade && isFacingBack(dancer);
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
      ctx.globalAlpha = skeletonOpacity * (isDimmed ? 0.13 : isFocused || isSelected ? 1 : 0.78);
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
    ctx.globalAlpha = skeletonOpacity * (isDimmed ? 0.18 : isFocused ? 1 : 0.9);

    if (dancer.keypoints.length >= 17) {
      if (silhouetteMode) {
        const mappedPts: (Vec2 | null)[] = dancer.keypoints.map((kp, idx) => {
          const p = kp?.[2] >= 0.3 ? kp : estimate?.[idx];
          return p ? [map.x(p[0]), map.y(p[1])] : null;
        });
        const bodyH = Math.max(20, Math.abs(map.y(y2) - map.y(y1)));
        ctx.save();
        ctx.globalAlpha = skeletonOpacity * (isDimmed ? 0.14 : isFocused ? 0.72 : 0.52);
        drawBodySilhouette(ctx, mappedPts, color, skeletonScale, bodyH, facingBack);
        ctx.restore();
      } else {
        const lineColor = facingBack ? darkenHex(color, 0.48) : color;
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = (isFocused ? 2.6 : 1.7) * skeletonScale;
        ctx.lineCap = "round";
        for (const [aIdx, bIdx] of COCO_SKELETON_EDGES) {
          const kpA = dancer.keypoints[aIdx];
          const kpB = dancer.keypoints[bIdx];
          const a = kpA?.[2] >= 0.3 ? kpA : estimate?.[aIdx];
          const b = kpB?.[2] >= 0.3 ? kpB : estimate?.[bIdx];
          if (!a || !b) continue;
          ctx.setLineDash(a === kpA && b === kpB ? [] : [4, 3]);
          ctx.beginPath();
          ctx.moveTo(map.x(a[0]), map.y(a[1]));
          ctx.lineTo(map.x(b[0]), map.y(b[1]));
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = lineColor;
        for (const kp of dancer.keypoints) {
          if (kp[2] < 0.3) continue;
          ctx.beginPath();
          ctx.arc(map.x(kp[0]), map.y(kp[1]), isFocused ? 3 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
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
