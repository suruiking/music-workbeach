"""Discover and scan local music folders for MELLOW's home page.

Netease Cloud Music stores its download folder in a few well-known locations,
and also records paths in %LOCALAPPDATA%\\Netease\\CloudMusic\\Library.  Only
directory listings and file metadata are read during a scan; files are served
by opaque IDs after the user chooses to import a track.
"""
from __future__ import annotations

__all__ = ['MusicScanError', 'auto_scan', 'find_netease_roots', 'file_for_id',
           'scan_directory']

import sqlite3
import hashlib
import os
import re
import threading
import unicodedata
from pathlib import Path

_AUDIO_TYPES = {
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/ogg',
    '.ncm': 'application/octet-stream',
}
_SIDECAR_TYPES = {
    '.lrc': 'text/plain; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
}
_NETEASE_NAMES = frozenset({
    'cloudmusic', 'neteasecloudmusic', 'neteasemusic', 'netease cloud music',
    '网易云音乐', 'netease',
})
_VIP_DIRS = ('VipSongsDownload', 'VipSoundDownload')
_SKIP_DIRS = frozenset({
    'cache', 'temp', 'tempd', 'log', 'webdata', 'webapp91x64', 'node_modules',
    '.git', '.svn', '__pycache__', '$recycle.bin', 'system volume information',
})
_MAX_DEPTH = 4
_MAX_TRACKS = 2000
_LIBRARY_LIMIT = 32 * 1024 * 1024
_DRIVE_PATH = re.compile(rb'[A-Za-z]:[\\/][^\x00-\x1f"<>|?*\r\n]{1,300}')
_LOCK = threading.Lock()
_FILES = {}
_FILE_IDS = {}


class MusicScanError(ValueError):
    """A selected music directory could not be scanned."""


def _fold(value):
    return unicodedata.normalize('NFKC', value).casefold().strip()


def _stem_key(name):
    key = _fold(Path(name).stem)
    return re.sub(r'\s*\([^)]*双语[^)]*\)$', '', key)


def _looks_like_netease_root(path):
    name = _fold(path.name)
    if name in _NETEASE_NAMES:
        return True
    return any((path / child).is_dir() for child in _VIP_DIRS)


def _windows_drives():
    if os.name != 'nt':
        return []
    try:
        import ctypes
        kernel = ctypes.windll.kernel32
        mask = kernel.GetLogicalDrives()
        kernel.GetDriveTypeW.argtypes = [ctypes.c_wchar_p]
        kernel.GetDriveTypeW.restype = ctypes.c_uint
        result = []
        for index in range(26):
            if not mask & (1 << index):
                continue
            root = '%s:\\' % chr(65 + index)
            if kernel.GetDriveTypeW(root) in (2, 3):
                result.append(Path(root))
        return result
    except (AttributeError, OSError, ValueError):
        return [Path('%s:\\' % letter) for letter in 'CDEFGHIJKLMNOPQRSTUVWXYZ'
                if os.path.isdir('%s:\\' % letter)]


def _known_roots():
    home = Path.home()
    candidates = []
    roots = [
        home / 'Music' / 'CloudMusic', home / 'Music' / '网易云音乐',
        home / 'Music' / 'NetEaseCloudMusic', home / 'Music' / 'NeteaseCloudMusic',
        home / 'Music' / 'Netease' / 'CloudMusic', home / 'Music' / 'Netease',
        home / 'CloudMusic', home / 'Downloads' / 'CloudMusic',
        home / 'Downloads' / '网易云音乐', home / 'Documents' / 'CloudMusic',
    ]
    candidates.extend(roots)
    for drive in _windows_drives():
        for name in ('CloudMusic', '网易云音乐', 'NetEaseCloudMusic', 'NeteaseCloudMusic'):
            candidates.append(drive / name)
            candidates.append(drive / 'Music' / name)
            candidates.append(drive / 'Netease' / name)
    packages = os.environ.get('LOCALAPPDATA')
    if packages:
        packages = Path(packages) / 'Packages'
        if packages.is_dir():
            try:
                for package in packages.iterdir():
                    if _fold(package.name).startswith('1f8b0f94'):
                        state = package / 'LocalState'
                        candidates.extend([state / 'download' / 'music',
                                           state / 'Music', state / 'CloudMusic'])
            except OSError:
                pass
    return candidates


def _library_files():
    locations = []
    for variable in ('LOCALAPPDATA', 'APPDATA'):
        base = os.environ.get(variable)
        if not base:
            continue
        root = Path(base) / 'Netease' / 'CloudMusic'
        locations.extend([root / 'Library' / 'library.dat',
                          root / 'Library' / 'library_bak.dat'])
    return locations


def _library_roots():
    found = set()
    for location in _library_files():
        try:
            if location.stat().st_size > _LIBRARY_LIMIT:
                continue
            data = location.read_bytes()
        except OSError:
            continue
        for match in _DRIVE_PATH.finditer(data):
            raw = match.group(0)
            text = raw.decode('utf-8', 'ignore')
            try:
                path = Path(text)
                is_dir = path.is_dir()
                is_file = path.is_file()
            except (OSError, ValueError):
                continue
            if not is_dir and not is_file:
                continue
            current = path if is_dir else path.parent
            for _ in range(4):
                try:
                    if _looks_like_netease_root(current):
                        found.add(current)
                except OSError:
                    pass
                parent = current.parent
                if parent == current:
                    break
                current = parent
    return found


def find_netease_roots():
    """Return likely Netease download folders, most plausible first."""
    candidates = {}
    for path in _known_roots():
        try:
            if path.is_dir() and _looks_like_netease_root(path):
                candidates[os.path.normcase(os.path.abspath(path))] = path
        except OSError:
            continue
    for path in _library_roots():
        try:
            candidates[os.path.normcase(os.path.abspath(path))] = path
        except OSError:
            continue

    def rank(path):
        try:
            vip = any((path / child).is_dir() for child in _VIP_DIRS)
        except OSError:
            vip = False
        canonical = _fold(path.name) in _NETEASE_NAMES
        return (0 if vip else 1, 0 if canonical else 1, len(path.parts), _fold(str(path)))

    return sorted(candidates.values(), key=rank)


def _skip_directory(name):
    key = _fold(name)
    return key.startswith('.') or key in _SKIP_DIRS


def _file_id(path):
    absolute = os.path.abspath(str(path))
    key = os.path.normcase(absolute)
    with _LOCK:
        existing = _FILE_IDS.get(key)
        if existing:
            return existing
        ident = hashlib.sha256(key.encode('utf-8', 'surrogatepass')).hexdigest()[:24]
        _FILE_IDS[key] = ident
        _FILES[ident] = absolute
        return ident


def file_for_id(ident):
    """Resolve an opaque scanned-file ID to (path, MIME type)."""
    if not isinstance(ident, str) or len(ident) != 24:
        return None
    with _LOCK:
        absolute = _FILES.get(ident)
    if not absolute:
        return None
    path = Path(absolute)
    if not path.is_file():
        return None
    suffix = path.suffix.lower()
    mime = _AUDIO_TYPES.get(suffix) or _SIDECAR_TYPES.get(suffix)
    if not mime:
        return None
    return path, mime


def _index_entries():
    """Read only public catalog fields from a bounded, in-memory SQLite snapshot."""
    entries = {}
    for location in _library_files():
        try:
            with location.open('rb') as src:
                if os.fstat(src.fileno()).st_size > _LIBRARY_LIMIT:
                    continue
                data = src.read(_LIBRARY_LIMIT + 1)
            if len(data) > _LIBRARY_LIMIT or not data.startswith(b'SQLite format 3\0'):
                continue
            db = sqlite3.connect(':memory:')
            try:
                db.deserialize(data)
                db.execute('PRAGMA query_only=ON')
                db.execute('PRAGMA trusted_schema=OFF')
                for path, size, tid, duration, title, artist, album in db.execute(
                        'SELECT file,filesize,tid,duration,title,artist,album FROM track'):
                    if not isinstance(path, str) or not isinstance(size, int):
                        continue
                    item = {}
                    if re.fullmatch(r'[1-9][0-9]{0,14}', str(tid)):
                        item['songId'] = str(tid)
                    if isinstance(duration, (int, float)) and 0 < duration < 86400000:
                        item['duration'] = duration / 1000
                    for key, value in [('title', title), ('artist', artist), ('album', album)]:
                        if isinstance(value, str) and value.strip():
                            item[key] = value.strip(' ,')[:500]
                    entries.setdefault((os.path.normcase(path), size), item)
            finally:
                db.close()
        except (OSError, sqlite3.Error, AttributeError, ValueError):
            continue
    return entries


def embedded_jpeg(path):
    """Return a plain JPEG thumbnail only. Stop reading at its end marker."""
    if path.suffix.lower() != '.ncm':
        return None
    with path.open('rb') as src:
        head = src.read(65536)
        start = head.find(b'\xff\xd8\xff')
        if start < 0:
            return None
        image = bytearray(head[start:])
        pos = 3
        while len(image) <= 4 * 1024 * 1024:
            end = image.find(b'\xff\xd9', pos)
            if end >= 0:
                return bytes(image[:end + 2]) if image.find(b'\xff\xda', 0, end) >= 0 else None
            pos = len(image) - 1
            chunk = src.read(65536)
            if not chunk:
                break
            image.extend(chunk)
    return None


def scan_directory(root, limit=_MAX_TRACKS):
    """Recursively list playable audio and NCM files under one directory."""
    try:
        root = Path(root).expanduser().resolve(strict=True)
    except (OSError, RuntimeError, TypeError, ValueError) as error:
        raise MusicScanError('文件夹不存在或无法访问。') from error
    if not root.is_dir():
        raise MusicScanError('所选路径不是文件夹。')

    audio = []
    sidecars = {}
    stack = [(root, 0)]
    while stack:
        directory, depth = stack.pop()
        try:
            entries = list(os.scandir(directory))
        except OSError:
            continue
        for entry in entries:
            try:
                if entry.is_dir(follow_symlinks=False):
                    if depth < _MAX_DEPTH and not _skip_directory(entry.name):
                        stack.append((Path(entry.path), depth + 1))
                    continue
                if not entry.is_file(follow_symlinks=False):
                    continue
                suffix = Path(entry.name).suffix.lower()
                if suffix not in _AUDIO_TYPES and suffix not in _SIDECAR_TYPES:
                    continue
                stat = entry.stat(follow_symlinks=False)
                if stat.st_size <= 0 or _fold(entry.name).startswith('.'):
                    continue
                path = Path(entry.path)
                relative = os.path.relpath(str(path.parent), str(root))
                record = {
                    'path': path, 'name': entry.name,
                    'folder': '' if relative == '.' else relative,
                    'key': _stem_key(entry.name), 'mtime': stat.st_mtime,
                    'size': stat.st_size,
                }
                if suffix in _AUDIO_TYPES:
                    audio.append(record)
                else:
                    sidecars.setdefault((str(path.parent), record['key']), []).append(record)
            except OSError:
                continue

    audio.sort(key=lambda item: (-item['mtime'], _fold(item['name']), item['folder']))
    total = len(audio)
    tracks = []
    catalog = _index_entries() if audio else {}
    for item in audio[:limit]:
        extras = sidecars.get((str(item['path'].parent), item['key']), [])
        extras = sorted(extras, key=lambda extra: (
            0 if Path(extra['name']).suffix.lower() == '.lrc' else 1, _fold(extra['name'])))
        tracks.append({
            'name': item['name'],
            'folder': item['folder'],
            'size': item['size'],
            'catalog': catalog.get((os.path.normcase(str(item['path'])), item['size']), {}),
            'modified': int(item['mtime'] * 1000),
            'format': Path(item['name']).suffix.lower().lstrip('.'),
            'hasLyrics': any(Path(extra['name']).suffix.lower() == '.lrc' for extra in extras),
            'audio': {
                'id': _file_id(item['path']), 'name': item['name'],
                'mime': _AUDIO_TYPES.get(Path(item['name']).suffix.lower(), 'application/octet-stream'),
            },
            'extras': [{
                'id': _file_id(extra['path']), 'name': extra['name'],
                'kind': 'lyrics' if Path(extra['name']).suffix.lower() == '.lrc' else 'image',
                'mime': _SIDECAR_TYPES.get(Path(extra['name']).suffix.lower(), 'application/octet-stream'),
            } for extra in extras],
        })
    return {'root': str(root), 'tracks': tracks, 'total': total, 'truncated': total > limit}


def auto_scan(limit=_MAX_TRACKS):
    """Find the Netease download folder and list its audio."""
    fallback = None
    for root in find_netease_roots():
        try:
            result = scan_directory(root, limit)
        except MusicScanError:
            continue
        if result['tracks']:
            return result
        if fallback is None:
            fallback = result
    return fallback or {'root': None, 'tracks': [], 'total': 0, 'truncated': False}
