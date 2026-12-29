"""Local portable project index. Read only manifests, never open embedded media."""
import json
import os
from pathlib import Path
import tempfile
import uuid

EXPORTS = Path(__file__).resolve().parent / 'exports'
SYNC = EXPORTS / 'agent-library'
MAX_BYTES = 512 * 1024 * 1024


def manifest(path):
    with path.open('rb') as f:
        length = int.from_bytes(f.read(4), 'big')
        if not 0 < length <= 16_000_000:
            raise ValueError('工程清单大小无效')
        p = json.loads(f.read(length))
    if (not isinstance(p, dict) or p.get('format') != 'Mellow/1'
            or not isinstance(p.get('settings'), dict) or not isinstance(p.get('files'), list)
            or not isinstance(p.get('lyrics'), list)):
        raise ValueError('工程格式无效')
    files = {}
    for entry in p['files']:
        key, size = entry['key'], entry['size']
        if not isinstance(key, str) or key in files or type(size) is not int or size < 0:
            raise ValueError('素材清单无效')
        files[key] = size
    if length + 4 + sum(files.values()) != path.stat().st_size:
        raise ValueError('工程文件不完整')
    return p, files


def save(stream, size):
    if not 4 < size <= MAX_BYTES:
        raise ValueError('同步工程大小限制为 512 MB')
    SYNC.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=SYNC, delete=False) as f:
        tmp = Path(f.name)
    try:
        with tmp.open('wb') as f:
            while size:
                chunk = stream.read(min(size, 1024 * 1024))
                if not chunk:
                    raise ValueError('工程传输中断')
                f.write(chunk)
                size -= len(chunk)
        p, files = manifest(tmp)
        ident = str(uuid.UUID(str(p.get('id'))))
        if not files.get('audio'):
            raise ValueError('缺少音频')
        target = SYNC / (ident + '.mellow')
        if target.exists() and manifest(target)[0].get('updated', 0) > p.get('updated', 0):
            return {'status': 'newer'}
        os.replace(tmp, target)
        return {'status': 'saved'}
    finally:
        tmp.unlink(missing_ok=True)


def projects(query='', folder=None, limit=30):
    roots = [Path(folder)] if folder else [SYNC, EXPORTS, Path.home() / 'Downloads']
    if not folder and os.getenv('MELLOW_PROJECTS'):
        roots.extend(Path(s) for s in os.environ['MELLOW_PROJECTS'].split(os.pathsep) if s)
    rows, skipped = [], 0
    for root in dict.fromkeys(roots):
        if not root.is_dir():
            continue
        for path in root.glob('*.mellow'):
            if path.is_symlink() or not path.is_file():
                continue
            try:
                p, files = manifest(path)
                s = p['settings']
                row = dict(project=str(path), name=p.get('name'), title=s.get('title'),
                           artist=s.get('artist'), song_id=p.get('songId'), id=p.get('id'))
                if query.strip().casefold() not in ' '.join(str(x or '') for x in row.values()).casefold():
                    continue
                row.update(duration=p.get('duration'), template=s.get('template'), ratio=s.get('aspect-ratio'),
                           has_audio=bool(files.get('audio')), has_cover=bool(files.get('cover')),
                           lyrics=len(p['lyrics']), translated=sum(bool(l.get('translation')) for l in p['lyrics']),
                           source='studio_backup' if root == SYNC else 'portable',
                           modified=path.stat().st_mtime_ns // 1000000)
                rows.append(row)
            except (ValueError, OSError, KeyError, TypeError, AttributeError, RecursionError):
                skipped += 1
    rows.sort(key=lambda r: r['modified'], reverse=True)
    return dict(matches=rows[:limit], total=len(rows), truncated=len(rows)>limit, skipped=skipped,
                studio_folder=str(SYNC))
