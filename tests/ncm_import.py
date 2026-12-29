"""Offline checks for NCM import in the shared CLI and MCP operations."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT))

from ncm_builder import build_ncm
from mellow_agent import Job, search, sources, import_local_audio

audio = (ROOT / 'media' / 'demo.wav').read_bytes()
cover = (ROOT / 'media' / 'cover.jpg').read_bytes()
meta = {
    'musicName': 'NCM MCP 测试',
    'artist': [['测试歌手', '1']],
    'album': '导入测试',
    'format': 'wav',
    'duration': 32000,
}

with tempfile.TemporaryDirectory() as folder:
    folder = Path(folder)
    original = folder / 'Artist - Song.ncm'
    original.write_bytes(build_ncm(audio, meta, cover))
    (folder / 'Artist - Song.lrc').write_text('[00:00.00]a\n[00:02.00]b\n', encoding='utf-8')
    (folder / 'broken.ncm').write_bytes(b'placeholder')

    found = search('', str(folder))
    valid = next(item for item in found['matches'] if item['path'] == str(original))
    broken = next(item for item in found['matches'] if item['path'].endswith('broken.ncm'))
    assert valid['supported'] and valid['status'] == 'supported'
    assert valid['timed_lines'] == 2
    assert not broken['supported'] and broken['status'] == 'needs_project_or_audio'

    with tempfile.TemporaryDirectory() as scratch:
        files, hints = sources(Job(audio=str(original)), Path(scratch))
        assert files['audio'].suffix == '.wav'
        assert files['audio'].read_bytes() == audio
        assert files['lrc'] == folder / 'Artist - Song.lrc'
        assert files['cover'].read_bytes() == cover
        assert hints['title'] == 'NCM MCP 测试'
        assert hints['artist'] == '测试歌手'
        assert hints['album'] == '导入测试'
        assert hints['duration'] == 32.0

    imported = import_local_audio(str(original))
    assert imported['ncm'] and imported['format'] == 'ncm'
    assert imported['audio_format'] == 'wav' and Path(imported['audio']).read_bytes() == audio
    assert imported['title'] == 'NCM MCP 测试' and imported['job']['title'] == 'NCM MCP 测试'
    assert imported['artist'] == '测试歌手' and imported['album'] == '导入测试'
    assert imported['lyrics_status'] == 'timed' and imported['timed_lines'] == 2
    assert imported['job']['lyrics'] == imported['lyrics']
    assert imported['job']['cover'] == imported['cover']
    assert Path(imported['cover']).read_bytes() == cover
    assert Path(imported['cache_dir']).name == imported['import_id']

    cli = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / 'mellow.py'),
                          'import', str(original)], capture_output=True, encoding='utf-8', timeout=60)
    assert cli.returncode == 0, cli.stdout + cli.stderr
    imported_cli = json.loads(cli.stdout)
    assert imported_cli['job']['audio'] == imported['job']['audio']
    assert imported_cli['title'] == 'NCM MCP 测试'

    with tempfile.TemporaryDirectory() as scratch:
        files, hints = sources(Job(song='Song', folder=str(folder)), Path(scratch))
        assert files['audio'].suffix == '.wav' and hints['title'] == 'NCM MCP 测试'

    try:
        with tempfile.TemporaryDirectory() as scratch:
            sources(Job(audio=str(folder / 'broken.ncm')), Path(scratch))
    except ValueError as error:
        assert 'NCM' in str(error), error
    else:
        raise AssertionError('a broken NCM was imported')

print('NCM CLI/MCP import checks passed')
