"""Export the camera-specific 2D overlay for the Aqours dance focus video."""
import json
from pathlib import Path

from export_web import build_compact

ROOT = Path(__file__).resolve().parents[1]
SONGS = ROOT / "web/public/songs"
VIDEO = "GqePp8gJB_M"

# Inclusive frame numbers at 15 fps. IDs change at crossings and camera cuts.
SPANS = {
    "chika": [(82,99,54),(150,582,101),(584,692,136),(727,765,252),(780,808,298),(809,1308,252),(1322,1430,379)],
    "riko": [(63,99,39),(150,692,97),(767,963,287),(964,1308,326),(1322,1430,377)],
    "kanan": [(97,99,64),(153,455,107),(462,466,136),(472,592,133),(601,1308,211),(1322,1430,370)],
    "dia": [(95,99,62),(152,473,104),(478,580,136),(585,963,101),(964,1306,325),(1352,1430,405)],
    "you": [(86,99,55),(150,1308,95),(1322,1430,378)],
    "yoshiko": [(97,99,63),(151,450,102),(469,479,106),(483,500,151),(501,511,164),(512,529,175),(530,728,164),(732,1274,265),(1281,1308,344),(1330,1430,391)],
    "hanamaru": [(94,99,60),(152,466,105),(480,489,104),(498,723,166),(724,1280,244),(1293,1308,355),(1341,1430,397)],
    "mari": [(95,99,61),(151,505,103),(508,782,173),(783,1308,284),(1329,1430,389)],
    "ruby": [(93,99,59),(153,453,106),(459,463,133),(469,475,136),(478,580,149),(584,590,206),(596,1308,207),(1322,1430,381)],
}

# Centre x, top and bottom in the 1920x1080 frame. No pose is inferred from these boxes.
LANDMARKS = {
    "riko": [(699, 450, 460, 710), (745, 452, 465, 710), (762, 455, 475, 715)],
    "chika": [(700, 960, 475, 730), (718, 960, 475, 730), (768, 960, 475, 720)],
    "yoshiko": [(461, 622, 485, 740)],
    "hanamaru": [(472, 830, 495, 780), (1287, 905, 510, 765)],
    "ruby": [(715, 1450, 518, 810), (725, 1450, 520, 810)],
}


def main():
    raw = json.loads((ROOT / "data/output" / VIDEO / "raw_tracks.json").read_text())
    song = json.loads((SONGS / "aeG8SRFnLr4.json").read_text(encoding="utf8"))
    assert raw["video"]["fps"] == 15 and len(raw["frames"]) == 1432
    frames = [{"dancers": []} for _ in raw["frames"]]
    for tid, member in song["track_member_map"].items():
        track = {}
        for first, last, raw_id in SPANS[member]:
            for i in range(first, last + 1):
                for d in raw["frames"][i]["detections"]:
                    if d["track_id"] == raw_id:
                        track[i] = {k: d[k] for k in ("bbox", "keypoints", "foot_uv")}

        # Close-ups have no full body. Mark the visible subject without inventing joints.
        def portrait(first, last, x, y, end_y):
            for i in range(first, last + 1):
                top = y + (end_y - y) * (i - first) / (last - first)
                track[i] = dict(bbox=[x-230,top,x+230,1080], foot_uv=[x,1100],
                                keypoints=[[0,0,0]]*17, partial=True)

        if member == "chika":
            portrait(51, 71, 960, 830, 200)
            portrait(72, 81, 960, 200, 95)
            portrait(125, 148, 960, 6, 6)
        elif member == "yoshiko":
            portrait(100, 108, 280, 10, 10)
        elif member == "mari":
            portrait(110, 124, 1510, 10, 10)

        for i, x, top, bottom in LANDMARKS.get(member, []):
            track[i] = dict(bbox=[x-60, top, x+60, bottom], foot_uv=[x, bottom],
                            keypoints=[[0,0,0]]*17)

        # Bridge gaps only within the continuous wide shot. The back row holds
        # position behind the other members during the three-column formation.
        for a, b in zip(sorted(track), sorted(track)[1:]):
            if not (150 <= a < b <= 1308 and 1 < b-a <= 46):
                continue
            def mix(x, y, ratio):
                if isinstance(x, list):
                    return [mix(u, v, ratio) for u, v in zip(x, y)]
                return x + (y - x) * ratio
            for i in range(a+1, b):
                track[i] = {k: mix(v, track[b][k], (i-a)/(b-a)) for k,v in track[a].items()}
                track[i]["occluded"] = True
        for i, *_ in LANDMARKS.get(member, []):
            track[i]["occluded"] = True
        for i, obs in track.items():
            frames[i]["dancers"].append(dict(track_id=int(tid), member_id=member,
                                            x=0, y=0, heading=0, **obs))
    song.update(frames=frames, video=raw["video"], audio=dict(bpm=181, downbeat_offset_sec=0))
    out = build_compact(song)
    (SONGS / f"{VIDEO}.tracking.json").write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf8")


if __name__ == "__main__":
    main()
