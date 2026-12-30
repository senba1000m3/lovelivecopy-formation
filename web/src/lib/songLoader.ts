import type {
  AnchorKind,
  DancerObservation,
  FormationDocument,
  FrameData,
  Keypoint,
  Vec3,
} from "@shared/schema/formation.ts";

export interface SongVideoSource {
  id: string;
  label: string;
  youtubeId?: string;
  bilibiliId?: string;
  mediaUrl?: string;
  locked?: boolean;
  cloudCopy?: boolean;
  localUrl?: string;
  flipped?: boolean;
  offsetSec?: number;
  driftPerSec?: number;
  syncCuts?: { at: number; offsetSec: number }[];
  clipStartSec?: number;
  clipEndSec?: number;
  trackingFile?: string;
}

export function videoClipTime(source: SongVideoSource, time: number, offset = source.offsetSec ?? 0) {
  const start = source.clipStartSec ?? 0;
  const end = source.clipEndSec ?? Infinity;
  for (const cut of source.syncCuts ?? []) {
    if (time < cut.at) break;
    offset = cut.offsetSec;
  }
  const target = time + offset + time * (source.driftPerSec ?? 0);
  return {
    seconds: Math.max(start, Math.min(target, end)),
    active: target >= start && target < end,
    wait: Math.max(0, Math.ceil(start - target)),
  };
}

export interface SongManifestEntry {
  id: string;
  youtubeId: string;
  title: string;
  artist: string;
  durationSec: number;
  trimStartSec?: number;
  trimEndSec?: number;
  flipped?: boolean;
  file: string;
  trackingSourceId?: string;
  fallbackOffsetSec?: number;
  preferLocalVideos?: boolean;
  videos?: SongVideoSource[];
}

export interface CompactTrack {
  id: number;
  member: string | null;
  data: string;
  absent?: number[];
  facing?: [firstFrame: number, lastFrame: number, back: boolean][];
}

export interface CompactSong {
  format: 2;
  video: FormationDocument["video"];
  stage: Omit<FormationDocument["stage"], "homography">;
  audio: Omit<FormationDocument["audio"], "formations">;
  roster: FormationDocument["roster"];
  track_member_map: Record<string, string>;
  frame_count: number;
  tracks: CompactTrack[];
}

const ANCHORS: AnchorKind[] = ["ankles", "knees", "hips", "shoulders", "head", "arm", "bbox"];
const FLAG_OCCLUDED = 1;
const FLAG_HIDDEN = 2;
const FLAG_PARTIAL = 4;
const FLAG_STABLE = 8;
const FLAG_POSE = 16;
const FLAG_AIRBORNE = 32;
const ANCHOR_SHIFT = 6;
const POS_SCALE = 1000;
const HEADING_SCALE = 1000;
const PIXEL_SCALE = 10;
const CONF_SCALE = 100;
const POSE_SCALE = 1000;
const KEYPOINT_COUNT = 17;

export function baseUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
}

export function songPath(id: string): string {
  return baseUrl(`songs/${encodeURIComponent(id)}/`);
}

export function readSongIdFromUrl(url: Pick<URL, "pathname" | "hash" | "search">): string | null {
  const hash = /^#\/(?:songs\/)?([^/?#]+)/.exec(url.hash)?.[1];
  const path = /\/songs\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  try {
    return hash ? decodeURIComponent(hash) : new URLSearchParams(url.search).get("song")
      || (path ? decodeURIComponent(path) : null);
  } catch {
    return null;
  }
}

export function isCompactSong(value: unknown): value is CompactSong {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { format?: unknown }).format === 2 &&
    Array.isArray((value as { tracks?: unknown }).tracks)
  );
}

class Reader {
  private pos = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = this.bytes[this.pos++];
      result += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) break;
      shift += 7;
    }
    return result % 2 === 0 ? result / 2 : -(result + 1) / 2;
  }

  deltas(state: number[], count: number): number[] {
    for (let i = 0; i < count; i++) state[i] += this.varint();
    return state;
  }
}

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

const round = (value: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

function decodeTrack(track: CompactTrack, frameCount: number): (DancerObservation | null)[] {
  const reader = new Reader(decodeBase64(track.data));
  const absent = new Set(track.absent ?? []);
  const pos = [0, 0, 0];
  const heading = [0];
  const bbox = [0, 0, 0, 0];
  const foot = [0, 0];
  const kp = new Array<number>(KEYPOINT_COUNT * 2).fill(0);
  const kc = new Array<number>(KEYPOINT_COUNT).fill(0);
  const pose = new Array<number>(KEYPOINT_COUNT * 3).fill(0);
  const out: (DancerObservation | null)[] = new Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    if (absent.has(f)) {
      out[f] = null;
      continue;
    }
    const flags = reader.varint();
    reader.deltas(pos, 3);
    const z = round(pos[2] / POS_SCALE, 3);
    const anchorCode = flags >> ANCHOR_SHIFT;
    const hidden = (flags & FLAG_HIDDEN) !== 0;
    const base = {
      track_id: track.id,
      member_id: track.member,
      x: round(pos[0] / POS_SCALE, 3),
      y: round(pos[1] / POS_SCALE, 3),
      z,
      occluded: (flags & FLAG_OCCLUDED) !== 0,
      raw_x: round(pos[0] / POS_SCALE, 3),
      raw_y: round(pos[1] / POS_SCALE, 3),
      confidence: hidden ? 0 : 1,
    };
    if (hidden) {
      out[f] = {
        ...base,
        visible: false,
        is_airborne: false,
        heading: 0,
        bbox: [0, 0, 0, 0],
        foot_uv: [0, 0],
        keypoints: Array.from({ length: KEYPOINT_COUNT }, () => [0, 0, 0] as Keypoint),
      };
      continue;
    }
    reader.deltas(heading, 1);
    reader.deltas(bbox, 4);
    reader.deltas(foot, 2);
    reader.deltas(kp, KEYPOINT_COUNT * 2);
    reader.deltas(kc, KEYPOINT_COUNT);
    const keypoints: Keypoint[] = [];
    for (let i = 0; i < KEYPOINT_COUNT; i++) {
      keypoints.push([
        kp[i * 2] / PIXEL_SCALE,
        kp[i * 2 + 1] / PIXEL_SCALE,
        kc[i] / CONF_SCALE,
      ]);
    }
    let pose3d: Vec3[] | undefined;
    if (flags & FLAG_POSE) {
      reader.deltas(pose, KEYPOINT_COUNT * 3);
      pose3d = [];
      for (let i = 0; i < KEYPOINT_COUNT; i++) {
        pose3d.push([
          pose[i * 3] / POSE_SCALE,
          pose[i * 3 + 1] / POSE_SCALE,
          pose[i * 3 + 2] / POSE_SCALE,
        ]);
      }
    }
    out[f] = {
      ...base,
      is_airborne: (flags & FLAG_AIRBORNE) !== 0,
      partial: (flags & FLAG_PARTIAL) !== 0,
      anchor: anchorCode > 0 ? ANCHORS[anchorCode - 1] : undefined,
      heading: heading[0] / HEADING_SCALE,
      bbox: [bbox[0] / PIXEL_SCALE, bbox[1] / PIXEL_SCALE, bbox[2] / PIXEL_SCALE, bbox[3] / PIXEL_SCALE],
      foot_uv: [foot[0] / PIXEL_SCALE, foot[1] / PIXEL_SCALE],
      keypoints,
      pose_3d: pose3d,
      pose_stable: (flags & FLAG_STABLE) !== 0,
    };
  }
  // Apply reviewed ranges before trimming, while indices still match the recording.
  for (const [first, last, back] of track.facing ?? []) {
    for (let f = first; f <= last; f++) {
      const d = out[f];
      if (!d || d.visible === false) continue;
      d.facingBack = back;
      if (d.occluded) continue;
      const k = d.keypoints;
      if (d.pose_3d || (k[5][0] < k[6][0]) === back) continue;
      // A reversed shoulder assignment also reverses the fallback 3D torso.
      for (const j of [5, 7, 9]) [k[j], k[j + 1]] = [k[j + 1], k[j]];
      if ((k[11][0] < k[12][0]) !== back) {
        for (const j of [11, 13, 15]) [k[j], k[j + 1]] = [k[j + 1], k[j]];
      }
      d.heading = Math.atan2(-Math.sin(d.heading), -Math.cos(d.heading));
    }
  }
  return out;
}

export function expandCompactSong(song: CompactSong): FormationDocument {
  const columns = song.tracks.map((track) => decodeTrack(track, song.frame_count));
  const fps = song.video.fps || 30;
  const frames: FrameData[] = [];
  for (let i = 0; i < song.frame_count; i++) {
    const dancers: DancerObservation[] = [];
    const closeup = song.video.closeups?.some(([start, end]) => start <= i && i <= end);
    for (const column of columns) {
      const d = column[i];
      if (closeup && d?.occluded) d.outOfShot = true;
      if (d) dancers.push(d);
    }
    frames.push({ frame_idx: i, t: round(i / fps, 4), dancers });
  }
  return {
    schema_version: "1.0.0",
    video: song.video,
    stage: {
      ...song.stage,
      homography: {
        matrix: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        image_points: [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        stage_points: [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
        calibrated: false,
      },
    },
    audio: { ...song.audio, formations: [] },
    roster: song.roster,
    track_member_map: song.track_member_map,
    frames,
    conflicts: [],
  };
}

export async function fetchManifest(): Promise<SongManifestEntry[]> {
  const res = await fetch(baseUrl("songs/index.json"));
  if (!res.ok) throw new Error(`manifest ${res.status}`);
  return (await res.json()) as SongManifestEntry[];
}

export async function resolvePracticeVideos(song: SongManifestEntry): Promise<SongManifestEntry> {
  const sources: SongVideoSource[] = song.videos ?? [
    { id: song.youtubeId, youtubeId: song.youtubeId, label: "定点カメラ" },
  ];
  const available = sources.filter(v => !v.locked);
  if (song.preferLocalVideos === false) return { ...song, videos: available };
  async function resolveVideo(video: SongVideoSource) {
    if (video.mediaUrl && !video.cloudCopy) return video;
    const localUrl = baseUrl(`videos/${encodeURIComponent(video.id)}.mp4`);
    try {
      const res = await fetch(localUrl, { method: "HEAD", signal: AbortSignal.timeout(3000) });
      if (res.ok && res.headers.get("Content-Type")?.startsWith("video/mp4")) {
        return { ...video, localUrl, mediaUrl: undefined };
      }
    } catch {
      // A failed local probe can still fall back to YouTube.
    }
    if (video.youtubeId && video.localUrl) return { ...video, localUrl: undefined };
    return video;
  }
  const videos = await Promise.all(available.map(resolveVideo));
  const tracked = videos.find(v => v.id === song.trackingSourceId);
  if (tracked?.localUrl || tracked?.mediaUrl) {
    return { ...song, trackingSourceId: undefined, videos: [tracked, ...videos.filter(v => v !== tracked)] };
  }
  if (song.trackingSourceId && !videos.some(v => v.youtubeId === song.youtubeId)) {
    const live = await resolveVideo({ id: song.youtubeId, youtubeId: song.youtubeId, label: "ライブ（大阪 Day 1・同期）", offsetSec: song.fallbackOffsetSec });
    return { ...song, videos: [live, ...videos.map(v => v === tracked ? { ...v, trackingFile: undefined } : v)] };
  }
  return { ...song, videos };
}

export function trimPractice(doc: FormationDocument, end = doc.video.duration_sec, start = 0): FormationDocument {
  end = Math.min(end, doc.video.duration_sec);
  if (end <= start || (!start && end === doc.video.duration_sec)) return doc;
  const duration = Number((end - start).toFixed(6));
  const inside = (t: number) => t >= start && t < end;
  const shift = (t: number) => Math.max(0, Math.min(end, t) - start);
  const frames = doc.frames.filter(f => f.t >= start && f.t <= end)
    .map((f, frame_idx) => ({ ...f, frame_idx, t: shift(f.t) }));
  const audio = doc.audio;
  const beats = audio.beats.filter(inside).map(shift);
  const downbeats = audio.downbeats?.filter(inside).map(shift);
  const clip = <T extends { start_sec: number; end_sec: number }>(items: T[]) =>
    items.filter(b => b.start_sec < end && b.end_sec > start)
      .map(b => ({ ...b, start_sec: shift(b.start_sec), end_sec: shift(b.end_sec) }));
  return {
    ...doc,
    video: { ...doc.video, duration_sec: duration, frame_count: frames.length },
    frames,
    audio: {
      ...audio,
      beats,
      downbeat_offset_sec: shift(audio.downbeat_offset_sec),
      beat_positions: audio.beat_positions?.filter((_, i) => inside(audio.beats[i])),
      downbeats,
      rms_30hz: audio.rms_30hz?.slice(Math.round(start * 30), Math.ceil(end * 30)),
      segments: audio.segments?.filter(s => s.start < end && s.end > start)
        .map(s => ({ ...s, start: shift(s.start), end: shift(s.end) })),
      bars_8count: clip(audio.bars_8count),
      formations: clip(audio.formations),
    },
  };
}

export async function fetchSong(entry: SongManifestEntry): Promise<FormationDocument> {
  const res = await fetch(baseUrl(entry.file));
  if (!res.ok) throw new Error(`song ${res.status}`);
  const parsed: unknown = await res.json();
  if (!isCompactSong(parsed)) throw new Error("unsupported song format");
  return trimPractice(expandCompactSong(parsed), entry.trimEndSec, entry.trimStartSec);
}
