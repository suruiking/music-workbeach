"""Fetch timed lyrics for a NetEase Cloud Music song link.

The flow follows LrcHelper (https://github.com/ludoux/LrcHelper): resolve the
song link, read clean original lyrics from /api/song/media, read the translation
from /api/song/lyric, then merge the timed lines by timestamp in the browser.
Only public NetEase endpoints are used; no account, .NET runtime or third-party
command line tool is required.
"""
from __future__ import annotations

__all__ = ['LyricLinkError', 'fetch']

import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict

_MUSIC_HOSTS = frozenset({'music.163.com', 'y.music.163.com', 'm.music.163.com'})
_SHORT_HOSTS = frozenset({'163cn.tv'})
_MAX_INPUT = 4000
_REQUEST_TIMEOUT = 10
_MIN_INTERVAL = 0.3
_JSON_LIMIT = 2 * 1024 * 1024
_CACHE_TTL = 600
_CACHE_LIMIT = 64
_LOCK = threading.RLock()
_LAST_REQUEST = 0.0
_CACHE = OrderedDict()

_HEADERS = {
    'User-Agent': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                   '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'),
    'Referer': 'https://music.163.com/',
    'Accept': 'application/json,text/plain,*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
}
_URL_PATTERN = re.compile(r'https?://[^\s<>"\'，。！？、；：）】》」』]+', re.I)
_BARE_PATTERN = re.compile(
    r'(?<![A-Za-z0-9.-])(?:(?:www\.|y\.|m\.)?music\.163\.com|163cn\.tv)/'
    r'[^\s<>"\'，。！？、；：）】》」』]+', re.I)
_TRAILING = '.,;:!?)]}>"\'，。；：！？、）】》」』'
_TIME_PATTERN = re.compile(r'\[\d{1,4}:\d{1,2}(?:[.:]\d{1,3})?\]')


class LyricLinkError(Exception):
    """A link, upstream service or lyrics response could not be used."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _normalized_host(host):
    value = (host or '').rstrip('.').lower()
    return value[4:] if value.startswith('www.') else value


def _host_and_parts(url, allow_short=True):
    try:
        parts = urllib.parse.urlsplit(url)
        host = _normalized_host(parts.hostname)
        port = parts.port
    except ValueError as error:
        raise LyricLinkError('网易云歌曲链接格式无效。') from error
    allowed = _MUSIC_HOSTS | _SHORT_HOSTS if allow_short else _MUSIC_HOSTS
    if (parts.scheme not in ('http', 'https') or not host or host not in allowed
            or parts.username is not None or parts.password is not None
            or port not in (None, 80, 443)):
        raise LyricLinkError('目前只支持网易云音乐歌曲链接。')
    return host, parts


class _CheckedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        _host_and_parts(target)
        return super().redirect_request(req, fp, code, msg, headers, target)


_OPENER = urllib.request.build_opener(_CheckedRedirect())


def _throttle():
    global _LAST_REQUEST
    wait = _MIN_INTERVAL - (time.monotonic() - _LAST_REQUEST)
    if wait > 0:
        time.sleep(wait)
    _LAST_REQUEST = time.monotonic()


def _headers(cookie=False, accept=None):
    result = dict(_HEADERS)
    if accept:
        result['Accept'] = accept
    if cookie:
        value = os.environ.get('MELLOW_NETEASE_COOKIE', '').strip()
        if value:
            result['Cookie'] = value
    return result


def _open(url, headers, timeout=_REQUEST_TIMEOUT):
    for attempt in range(2):
        _throttle()
        try:
            return _OPENER.open(urllib.request.Request(url, headers=headers), timeout=timeout)
        except urllib.error.HTTPError as error:
            if error.code in (429, 503) and attempt == 0:
                time.sleep(0.8)
                continue
            raise


def _http_error(error):
    if error.code == 429:
        return LyricLinkError('网易云音乐暂时限制了请求，请稍后再试。', 429)
    if error.code == 404:
        return LyricLinkError('歌曲不存在或已下架。', 404)
    return LyricLinkError('网易云音乐接口返回异常（HTTP %s）。' % error.code, 502)


def _resolve_short(url):
    with _LOCK:
        try:
            with _open(url, _headers(accept='text/html,application/xhtml+xml,*/*'),
                       timeout=8) as response:
                final = response.geturl()
                response.read(4096)
        except urllib.error.HTTPError as error:
            raise LyricLinkError('网易云短链接无法解析，请复制完整歌曲链接或歌曲 ID。', 502) from error
        except (urllib.error.URLError, OSError) as error:
            raise LyricLinkError('无法连接网易云音乐，请检查网络后重试。', 502) from error
    return final


def _fetch_json(url):
    with _LOCK:
        try:
            with _open(url, _headers(cookie=True)) as response:
                raw = response.read(_JSON_LIMIT + 1)
        except urllib.error.HTTPError as error:
            raise _http_error(error) from error
        except (urllib.error.URLError, OSError) as error:
            raise LyricLinkError('无法连接网易云音乐，请检查网络后重试。', 502) from error
    if len(raw) > _JSON_LIMIT:
        raise LyricLinkError('网易云音乐返回的歌词数据异常。', 502)
    try:
        data = json.loads(raw.decode('utf-8-sig'))
    except (UnicodeDecodeError, ValueError) as error:
        raise LyricLinkError('网易云音乐返回的歌词数据异常。', 502) from error
    if not isinstance(data, dict):
        raise LyricLinkError('网易云音乐返回的歌词数据异常。', 502)
    code = data.get('code')
    if code == -460:
        raise LyricLinkError('网易云音乐暂时限制了请求，请稍后再试。', 429)
    if code not in (None, 200):
        raise LyricLinkError('网易云音乐返回错误（code %s）。' % code, 502)
    return data


def _song_id_from_url(url):
    host, parts = _host_and_parts(url)
    if host in _SHORT_HOSTS:
        final = _resolve_short(url)
        host, parts = _host_and_parts(final)
        if host in _SHORT_HOSTS:
            raise LyricLinkError('网易云短链接无法解析，请复制完整歌曲链接或歌曲 ID。')
    candidates = [parts]
    if parts.fragment:
        candidates.append(urllib.parse.urlsplit(parts.fragment))
    for candidate in candidates:
        path = urllib.parse.unquote(candidate.path or '').lower()
        segments = [segment for segment in path.split('/') if segment]
        if 'song' not in segments:
            continue
        query = urllib.parse.parse_qs(candidate.query)
        for value in query.get('id', []):
            if value.isdigit() and 0 < len(value) <= 20 and int(value) > 0:
                return int(value)
        for segment in reversed(segments):
            if segment.isdigit() and 0 < len(segment) <= 20 and int(segment) > 0:
                return int(segment)
    if any(segment in ('playlist', 'album') for segment in path.split('/')):
        raise LyricLinkError('目前仅支持网易云单曲链接，请复制单曲的分享链接或歌曲 ID。')
    raise LyricLinkError('这个链接不是网易云音乐单曲链接。')


def parse_song_id(text):
    """Extract a NetEase song ID from a link, share text or plain number."""
    if not isinstance(text, str):
        raise LyricLinkError('请粘贴网易云音乐歌曲链接、分享文案或歌曲 ID。')
    text = text.strip()
    if not text:
        raise LyricLinkError('请粘贴网易云音乐歌曲链接、分享文案或歌曲 ID。')
    if len(text) > _MAX_INPUT:
        raise LyricLinkError('链接内容过长，请只保留歌曲链接或 ID。')
    if re.fullmatch(r'\d{1,20}', text):
        song_id = int(text)
        if song_id <= 0:
            raise LyricLinkError('歌曲 ID 无效。')
        return song_id
    urls = [match.group(0).rstrip(_TRAILING) for match in _URL_PATTERN.finditer(text)]
    if not urls:
        urls = ['https://' + match.group(0).rstrip(_TRAILING)
                for match in _BARE_PATTERN.finditer(text)]
    if not urls:
        raise LyricLinkError('没有找到网易云音乐歌曲链接。')
    error = None
    for url in urls:
        try:
            return _song_id_from_url(url)
        except LyricLinkError as caught:
            error = caught
    raise error or LyricLinkError('目前只支持网易云音乐歌曲链接。')


def _has_timed_text(text):
    if not isinstance(text, str) or not text.strip():
        return False
    for line in text.splitlines():
        if _TIME_PATTERN.search(line) and _TIME_PATTERN.sub('', line).strip():
            return True
    return False


def _media_lyric(data):
    lyric = data.get('lyric') if isinstance(data, dict) else ''
    return lyric.strip() if _has_timed_text(lyric) else ''


def _lyric_lrc(data):
    section = data.get('lrc') if isinstance(data, dict) else None
    lyric = section.get('lyric') if isinstance(section, dict) else ''
    return lyric.strip() if _has_timed_text(lyric) else ''


def _lyric_translation(data):
    section = data.get('tlyric') if isinstance(data, dict) else None
    lyric = section.get('lyric') if isinstance(section, dict) else ''
    return lyric.strip() if isinstance(lyric, str) else ''


def _metadata(detail):
    songs = detail.get('songs') if isinstance(detail, dict) else None
    if not isinstance(songs, list) or not songs or not isinstance(songs[0], dict):
        return '', '', ''
    song = songs[0]
    title = song.get('name') if isinstance(song.get('name'), str) else ''
    artists = song.get('ar') if isinstance(song.get('ar'), list) else song.get('artists')
    names = []
    if isinstance(artists, list):
        for artist in artists:
            if isinstance(artist, dict) and isinstance(artist.get('name'), str) and artist['name'].strip():
                names.append(artist['name'].strip())
    album = song.get('al') if isinstance(song.get('al'), dict) else song.get('album')
    album_name = album.get('name') if isinstance(album, dict) and isinstance(album.get('name'), str) else ''
    return title.strip(), ' / '.join(names), album_name.strip()


def search_songs(title, artist='', album='', duration=None, limit=8):
    """Rank public track metadata. Never infer a unique release from result order."""
    import math
    import unicodedata
    def norm(value):
        return ' '.join(unicodedata.normalize('NFKC', value).casefold().replace('’', "'").split())

    title, artist, album = (v.strip() for v in (title, artist, album))
    if not title or any(len(v)>180 for v in (title, artist, album)):
        raise LyricLinkError('请填写歌名，各字段最多 180 字。')
    if duration is not None and (not math.isfinite(duration) or duration <= 0):
        raise LyricLinkError('请提供实际时长（秒），未知时留空。')
    params = urllib.parse.urlencode(dict(s=' '.join(filter(None,[title,artist])),type=1,offset=0,limit=30))
    data = _fetch_json('https://music.163.com/api/search/get/web?' + params)
    result = data.get('result') or {}
    if not isinstance(result, dict) or not isinstance(result.get('songs', []), list):
        raise LyricLinkError('网易云搜索结果格式异常。', 502)
    rows, seen = [], set()
    for item in result.get('songs', []):
        if not isinstance(item,dict):
            continue
        sid=str(item.get('id',''))
        name, singer, record = _metadata({'songs':[item]})
        if not name or not re.fullmatch(r'[1-9][0-9]{0,14}',sid) or sid in seen:
            continue
        seen.add(sid)
        ms=item.get('duration') or item.get('dt')
        seconds=ms/1000 if isinstance(ms,(int,float)) and 0<ms<86400000 else None
        exact=norm(name)==norm(title)
        if not exact and norm(title) not in norm(name):
            continue
        artist_ok=bool(artist) and norm(artist) in [norm(singer), *map(norm,singer.split(' / '))]
        album_ok=not album or norm(album)==norm(record)
        time_ok=duration is None or (seconds is not None and abs(seconds-duration)<=2)
        if artist and not artist_ok:
            continue
        rows.append(dict(songId=sid,title=name,artist=singer,album=record,duration=seconds,
                         url='https://music.163.com/song?id='+sid,
                         exact=exact and artist_ok and album_ok and time_ok,
                         rank=4*int(album_ok)+2*int(time_ok)+int(exact)))
    rows.sort(key=lambda row: -row['rank'])
    for row in rows:
        del row['rank']
    exact_ids=[r['songId'] for r in rows if r['exact']]
    limit=max(1,min(30,limit))
    return dict(matches=rows[:limit],total=len(rows),truncated=len(rows)>limit,
                exact_ids=exact_ids,songId=exact_ids[0] if len(exact_ids)==1 else None)


def _best_effort(url):
    try:
        return _fetch_json(url), None
    except LyricLinkError as error:
        return None, error


def fetch(text):
    """Return {lrc, tlyric, title, artist, album, warning} for one song link."""
    song_id = parse_song_id(text)
    encoded_id = urllib.parse.quote(json.dumps([{'id': str(song_id)}], separators=(',', ':')))
    with _LOCK:
        cached = _CACHE.get(song_id)
        if cached and time.monotonic() - cached[0] < _CACHE_TTL:
            _CACHE.move_to_end(song_id)
            return dict(cached[1])

        media, media_error = _best_effort(
            'https://music.163.com/api/song/media?id=%d' % song_id)
        combined, combined_error = _best_effort(
            'https://music.163.com/api/song/lyric?os=pc&id=%d&tv=-1' % song_id)
        detail, _detail_error = _best_effort(
            'https://music.163.com/api/v3/song/detail?id=%d&c=%s' % (song_id, encoded_id))

        lrc = _media_lyric(media) or _lyric_lrc(combined)
        if not lrc:
            if media_error and (not combined or not _has_timed_text(_lyric_lrc(combined))):
                raise media_error
            if combined_error and (not media or not _has_timed_text(_media_lyric(media))):
                raise combined_error
            raise LyricLinkError('这首歌暂时没有可提取的时间轴歌词。', 404)
        tlyric = _lyric_translation(combined)
        warning = '译文接口暂时不可用，已提取原文歌词。' if combined_error else ''
        title, artist, album = _metadata(detail)
        result = {
            'songId': song_id,
            'title': title,
            'artist': artist,
            'album': album,
            'lrc': lrc,
            'tlyric': tlyric,
            'warning': warning,
        }
        if not warning:
            _CACHE[song_id] = (time.monotonic(), dict(result))
            if len(_CACHE) > _CACHE_LIMIT:
                _CACHE.popitem(last=False)
        return result
