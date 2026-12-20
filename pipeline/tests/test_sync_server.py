import numpy as np
import pytest

from pipeline.sync_server import FS, align, video_id


@pytest.mark.parametrize("url,expected", [
    ("https://youtu.be/ab_1Nqrxz74?t=15", "ab_1Nqrxz74"),
    ("https://www.youtube.com/watch?v=ab_1Nqrxz74&list=RD", "ab_1Nqrxz74"),
    ("https://www.bilibili.com/video/BV149yAYzEPQ/?p=1", "BV149yAYzEPQ"),
])
def test_video_id(url, expected):
    assert video_id(url) == expected


@pytest.mark.parametrize("url", ["http://localhost", "file:///test", "https://notyoutube.com/watch?v=ab_1Nqrxz74"])
def test_reject_unknown_source(url):
    with pytest.raises(ValueError):
        video_id(url)


def test_audio_alignment():
    rng = np.random.default_rng(47)
    song = rng.normal(size=FS*40)
    video = np.r_[np.zeros(FS*2), song[:FS*20], np.zeros(FS*3), song[FS*20:]]
    result = align(song, video)
    assert result["offsetSec"] == pytest.approx(2, abs=.02)
    assert result["syncCuts"][-1]["offsetSec"] == pytest.approx(5, abs=.02)
    with pytest.raises(LookupError):
        align(song, rng.normal(size=FS*40))
