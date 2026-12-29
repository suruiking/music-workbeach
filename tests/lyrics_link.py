"""Offline validation of NetEase link parsing and LrcHelper-style fetching."""
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lyrics_link as link

link._CACHE.clear()


def reject(value, status=400):
    try:
        link.fetch(value)
    except link.LyricLinkError as error:
        assert error.status == status, (error.status, status, error.message)
        return error.message
    raise AssertionError('accepted invalid input: ' + repr(value))


assert link.parse_song_id('186016') == 186016
assert link.parse_song_id('https://music.163.com/song?id=186016') == 186016
assert link.parse_song_id('http://music.163.com/song?id=186016&userid=1') == 186016
assert link.parse_song_id('https://y.music.163.com/m/song?id=186016&userid=1') == 186016
assert link.parse_song_id('https://music.163.com/#/song?id=186016') == 186016
assert link.parse_song_id('https://music.163.com/song/186016') == 186016
assert link.parse_song_id('分享周杰伦的单曲《晴天》: https://y.music.163.com/m/song?id=186016 (来自@网易云音乐)') == 186016
assert link.parse_song_id('music.163.com/song?id=186016') == 186016
with patch.object(link, '_resolve_short', return_value='https://music.163.com/song?id=403829717'):
    assert link.parse_song_id('https://163cn.tv/bgV5idlq') == 403829717

reject('')
reject('not a link', 400)
reject('https://example.com/song?id=186016')
reject('https://music.163.com/playlist?id=1')
reject('https://music.163.com/album?id=1')
reject('https://music.163.com/song?id=abc')
reject('https://music.163.com@example.com/song?id=186016')

LRC = '[00:01.000]Original line\n[00:02.000]Second line'
TLRC = '[00:01.000]第一句\n[00:02.000]第二句'
calls = []


def fake_api(url):
    calls.append(url)
    if '/api/song/media' in url:
        return {'code': 200, 'lyric': LRC}
    if '/api/song/lyric' in url:
        return {'code': 200, 'lrc': {'lyric': '[00:09.000]Fallback'}, 'tlyric': {'lyric': TLRC}}
    if '/api/v3/song/detail' in url:
        return {'code': 200, 'songs': [{'name': '晴天', 'ar': [{'name': '周杰伦'}], 'al': {'name': '叶惠美'}}]}
    raise AssertionError('unexpected URL ' + url)


with patch.object(link, '_fetch_json', side_effect=fake_api):
    result = link.fetch('https://music.163.com/song?id=186016')
    assert result['songId'] == 186016
    assert result['title'] == '晴天' and result['artist'] == '周杰伦' and result['album'] == '叶惠美'
    assert result['lrc'] == LRC and result['tlyric'] == TLRC and result['warning'] == ''
    assert len(calls) == 3
    assert any('/api/song/media' in url for url in calls)
    assert any('/api/song/lyric' in url and 'os=pc' in url for url in calls)
    link.fetch('https://music.163.com/song?id=186016')
    assert len(calls) == 3, 'successful result should be cached'
link._CACHE.clear()


def fallback_original(url):
    if '/api/song/media' in url:
        return {'code': 200, 'lyric': ''}
    if '/api/song/lyric' in url:
        return {'code': 200, 'lrc': {'lyric': LRC}, 'tlyric': {'lyric': TLRC}}
    if '/api/v3/song/detail' in url:
        raise link.LyricLinkError('detail unavailable', 502)
    raise AssertionError('unexpected URL ' + url)


with patch.object(link, '_fetch_json', side_effect=fallback_original):
    result = link.fetch('https://music.163.com/song?id=186017')
    assert result['lrc'] == LRC and result['tlyric'] == TLRC
    assert result['title'] == '' and result['warning'] == ''
link._CACHE.clear()


def translation_failure(url):
    if '/api/song/media' in url:
        return {'code': 200, 'lyric': LRC}
    if '/api/song/lyric' in url:
        raise link.LyricLinkError('rate limited', 429)
    if '/api/v3/song/detail' in url:
        return {'code': 200, 'songs': [{'name': '晴天', 'ar': [{'name': '周杰伦'}], 'al': {'name': '叶惠美'}}]}
    raise AssertionError('unexpected URL ' + url)


with patch.object(link, '_fetch_json', side_effect=translation_failure):
    result = link.fetch('https://music.163.com/song?id=186018')
    assert result['lrc'] == LRC and result['tlyric'] == ''
    assert '译文接口' in result['warning']
link._CACHE.clear()


def no_lyrics(url):
    if '/api/song/media' in url:
        return {'code': 200, 'lyric': '', 'nolyric': True}
    if '/api/song/lyric' in url:
        return {'code': 200, 'lrc': {'lyric': ''}, 'tlyric': {'lyric': ''}}
    if '/api/v3/song/detail' in url:
        return {'code': 200, 'songs': []}
    raise AssertionError('unexpected URL ' + url)


with patch.object(link, '_fetch_json', side_effect=no_lyrics):
    message = reject('https://music.163.com/song?id=186019', 404)
    assert '没有可提取' in message


def upstream_down(url):
    raise link.LyricLinkError('无法连接网易云音乐，请检查网络后重试。', 502)


with patch.object(link, '_fetch_json', side_effect=upstream_down):
    message = reject('https://music.163.com/song?id=186020', 502)
    assert '无法连接' in message

print('lyrics link checks passed')
