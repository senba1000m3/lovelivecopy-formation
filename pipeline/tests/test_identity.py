import json
import unittest
from types import SimpleNamespace

import numpy as np

from ikizulive_pipeline.paths import VideoPaths
from ikizulive_pipeline.floor_recovery import planted_floor_line
from ikizulive_pipeline.occlusion_speed import final_speed_clamp
from ikizulive_pipeline.reviewed import apply_labels, reviewed_frames, identity_report
from ikizulive_pipeline.seed_tracking import ambiguous_rows


class TestIdentity(unittest.TestCase):
    def test_new_song_labels_match_review(self):
        for video_id in ("cYus4NQJAhY", "SCJpVnb1T88"):
            paths = VideoPaths(video_id)
            review = json.loads(paths.review.read_text())
            frames = reviewed_frames(review, review["ranges"], review["frame_count"])
            for f, labels in json.loads(paths.manual_keyframes.read_text()).items():
                self.assertEqual(frames[int(f)], {int(k): v for k, v in labels.items()})
            if video_id == "cYus4NQJAhY":
                self.assertEqual(frames[2111][474], "chika")
                self.assertEqual(frames[2111][626], "ruby")

    def test_floor_contact_does_not_span_a_camera_cut(self):
        values = np.full(100, 800.0)
        values[18:82] = np.nan
        values[49] = 350
        line = planted_floor_line(np.arange(100), values)
        self.assertTrue(np.isnan(line[49]))
        self.assertEqual(line[5], 800)

    def test_stage_speed_correction_preserves_image_pose(self):
        dancers = [dict(x=x, y=0, member_id="a", foot_uv=[x, 30]) for x in (0, 0, 3, 3, 3)]
        doc = dict(frames=[dict(dancers=[d]) for d in dancers])
        self.assertGreater(final_speed_clamp(doc, 30), 0)
        self.assertLessEqual(max(abs(np.diff([d["x"] for d in dancers]))), 4.5 / 30)
        self.assertEqual(dancers[2]["foot_uv"], [3, 30])

    def test_dance_window(self):
        review = dict(frame_count=5, first_dance_frame=1, last_dance_frame=3,
                      ranges={"a": [[1, 3, 7]]})
        self.assertEqual(reviewed_frames(review, ["a"], 5),
                         [{}, {7: "a"}, {7: "a"}, {7: "a"}, {}])
        for start, end in [(0, 3), (1, 4)]:
            with self.assertRaises(ValueError):
                reviewed_frames(dict(review, ranges={"a": [[start, end, 7]]}), ["a"], 5)

    def test_crossing_and_short_occlusion(self):
        matches = [(0, 0), (1, 1)]
        tie = np.array([[1, 1.1], [1.1, 1]])
        self.assertEqual(ambiguous_rows(tie, matches, [0.6, 0]), {0, 1})
        self.assertFalse(ambiguous_rows(tie, matches, [0, 0]))
        self.assertFalse(ambiguous_rows(np.array([[1, 4], [4, 1]]), matches, [0.7, 0]))

    def test_three_way_overlap(self):
        self.assertEqual(ambiguous_rows(np.ones((3, 3)), [(0, 0), (1, 1), (2, 2)], [0.5]*3), {0, 1, 2})

    def test_manual_override_replaces_previous_owners(self):
        guard = SimpleNamespace(partial=False, anchor="ankles", foot_u=1, foot_v=2, keypoints=[], exp_h=100)
        dets = [dict(track_id=i, bbox=[i, 1, i+1, 3], confidence=1) for i in (11, 21)]
        cache = [dict(dets=dets, guarded=[guard, guard], xy=[(1, 2), (3, 4)])]
        tracks = {1: {0: {"_det_idx": 1}}, 2: {0: {"_det_idx": 0}}}
        apply_labels(cache, tracks, {"keke": 1, "ren": 2}, [(0, {11:"keke", 21:"ren"})], manual=True)
        self.assertEqual([t[0]["_det_idx"] for t in tracks.values()], [0, 1])
        with self.assertRaises(ValueError):
            apply_labels(cache, tracks, {"keke": 1}, [(0, {33:"keke"})], manual=True)

    def test_conflicting_ranges(self):
        bad = dict(frame_count=3, last_dance_frame=2, ranges={"a":[[0,1,1]], "b":[[1,2,1]]})
        with self.assertRaises(ValueError):
            reviewed_frames(bad, ["a", "b"], 3)

    def test_vitamin_summer(self):
        paths = VideoPaths("XohHORfR39E")
        review = json.loads(paths.review.read_text())
        frames = reviewed_frames(review, review["ranges"], 4436)
        for f, labels in json.loads(paths.manual_keyframes.read_text()).items():
            self.assertEqual(frames[int(f)], {int(k): v for k, v in labels.items()})
        for f in range(900, 1199):
            self.assertEqual([frames[f][i] for i in (42, 21, 5, 2, 11)], ["sumire", "keke", "mei", "ren", "natsumi"])
        for f in range(1649, 1681):
            self.assertEqual(frames[f][133], "sumire")
            self.assertNotIn("ren", frames[f].values())
        self.assertEqual(frames[1696][133], "ren")
        self.assertEqual(frames[2000][99], "sumire")
        self.assertEqual(frames[2000][147], "keke")
        self.assertEqual(frames[2000][96], "mei")
        self.assertFalse(any(frames[2852:]))

    def test_report_identifies_mismatch(self):
        dancer = dict(visible=True, occluded=False, member_id="ren", bbox=[0,0,1,1])
        doc = {"frames":[dict(frame_idx=0, t=0, dancers=[dancer])]}
        raw = [dict(detections=[dict(track_id=11, bbox=dancer["bbox"])])]
        result = identity_report(doc, raw, {0:{21:"ren"}})
        self.assertEqual(result["events"][0]["reason"], "manual_mismatch")
