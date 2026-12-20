import { font, token, withAlpha } from "./theme";

export interface LabelBox {
  trackId: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MemberLabel {
  trackId: number;
  text: string;
  color: string;
  x: number;
  y: number;
  estimated: boolean;
  selected: boolean;
  dimmed: boolean;
}

type Bounds = Omit<LabelBox, "trackId">;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

export function placeLabels(
  labels: (MemberLabel & { width: number })[], bounds: Bounds, above: boolean,
  obstacles: Bounds[] = [],
) {
  const used = [...obstacles];
  const h = 18;
  return [...labels].sort((a, b) =>
    Number(a.estimated) - Number(b.estimated) || a.trackId - b.trackId
  ).map(label => {
    const w = Math.min(bounds.w, label.width);
    const left = bounds.x, right = left + bounds.w - w;
    const top = bounds.y, bottom = top + bounds.h - h;
    const idealX = clamp(label.x - w / 2, left, right);
    const idealY = clamp(label.y + (above ? -h - 5 : 5), top, bottom);
    let best = { x: idealX, y: idealY, w, h };
    let score = Infinity;
    // For each row the nearest free slot starts at the anchor or beside a blocker.
    for (let row = 0; row <= used.length + 1 && row * 20 < score; row++) {
      for (const sign of row ? [above ? -1 : 1, above ? 1 : -1] : [0]) {
        const y = clamp(idealY + sign * row * 20, top, bottom);
        const blockers = used.filter(b => y + h + 2 > b.y && y < b.y + b.h + 2);
        for (const x of [idealX, ...blockers.flatMap(b => [b.x - w - 3, b.x + b.w + 3])]) {
          if (x < left || x > right || blockers.some(b => x + w + 2 > b.x && x < b.x + b.w + 2)) continue;
          const cost = Math.abs(x - idealX) * 1.35 + Math.abs(y - idealY)
            + ((above ? y > idealY : y < idealY) ? 65 : 0);
          if (cost < score) {
            score = cost;
            best = { x, y, w, h };
          }
        }
      }
    }
    used.push(best);
    return { ...best, trackId: label.trackId, label };
  });
}

export function drawLabels(ctx: CanvasRenderingContext2D, labels: MemberLabel[], bounds: Bounds,
  above: boolean, obstacles: Bounds[] = []): LabelBox[] {
  ctx.save();
  ctx.font = font(600, 12);
  const boxes = placeLabels(labels.map(l => ({
    ...l, width: Math.ceil(ctx.measureText(l.text).width) + 14,
  })), bounds, above, obstacles);
  for (const { x, y, w, h, label } of boxes) {
    ctx.globalAlpha = label.dimmed ? 0.28 : 0.9;
    ctx.strokeStyle = label.color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(label.estimated ? [3, 3] : []);
    ctx.beginPath();
    ctx.moveTo(label.x, label.y);
    ctx.lineTo(clamp(label.x, x + 7, x + w - 7), clamp(label.y, y, y + h));
    ctx.stroke();
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const { x, y, w, h, label } of boxes) {
    ctx.globalAlpha = label.dimmed ? 0.38 : 1;
    ctx.fillStyle = withAlpha(token("--color-ink"), 0.92);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 7);
    ctx.fill();
    ctx.setLineDash(label.estimated ? [3, 2] : []);
    ctx.strokeStyle = label.selected ? token("--color-fg") : label.color;
    ctx.lineWidth = label.selected ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = token("--color-fg");
    ctx.fillText(label.text, x + w / 2, y + h / 2 + 0.5, w - 6);
  }
  ctx.restore();
  return boxes;
}

export function labelAt(boxes: LabelBox[], x: number, y: number) {
  return boxes.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.trackId;
}
