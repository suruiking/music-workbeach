"""Exercise mellow_import through a fresh stdio MCP server using silent fixtures."""
import asyncio
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from ncm_builder import build_ncm

ROOT = Path(__file__).resolve().parents[1]


async def check(folder):
    params = StdioServerParameters(command=sys.executable, args=[
        '-B', '-X', 'utf8', str(ROOT / 'mellow.py'), 'mcp'], cwd=str(ROOT))
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        tools = (await client.list_tools()).tools
        assert 'mellow_import' in {tool.name for tool in tools}
        assert 'NCM' in next(tool for tool in tools if tool.name == 'mellow_import').description

        async def call(name, **args):
            response = await client.call_tool(name, args)
            assert not response.isError, response.content[0].text
            return response.structuredContent or json.loads(response.content[0].text)

        fixtures = {}
        for ext in ('mp3', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wav'):
            path = folder / f'歌手 - 试听.{ext}'
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc',
                            '-t', '2', '-metadata', 'title=Test', str(path)], check=True)
            path.with_suffix('.lrc').write_text('[00:00.10]test', encoding='utf8')
            result = await call('mellow_import', audio=str(path))
            assert result['codec'] and 1.8 < result['duration'] < 2.2, result
            assert result['timed_lines'] == 1 and result['job']['audio'] == str(path)
            fixtures[ext] = path
            if ext == 'mp3':
                assert result['title'] == 'Test'
        assert (await call('mellow_import', audio=str(path)))['import_id'] == result['import_id']

        ncm_path = folder / '歌手 - 试听.ncm'
        cover = (ROOT / 'media' / 'cover.jpg').read_bytes()
        ncm_path.write_bytes(build_ncm(fixtures['mp3'].read_bytes(), {
            'musicName': 'NCM 内嵌标题', 'artist': [['NCM 内嵌歌手', '1']],
            'album': 'NCM 专辑', 'format': 'mp3', 'duration': 2000,
        }, cover))
        ncm_path.with_suffix('.lrc').write_text('[00:00.10]ncm', encoding='utf8')
        ncm = await call('mellow_import', audio=str(ncm_path))
        assert ncm['ncm'] and ncm['format'] == 'ncm' and ncm['audio_format'] == 'mp3'
        assert ncm['title'] == 'NCM 内嵌标题' and ncm['artist'] == 'NCM 内嵌歌手'
        assert ncm['album'] == 'NCM 专辑' and ncm['job']['title'] == 'NCM 内嵌标题'
        assert Path(ncm['job']['audio']).is_file() and ncm['job']['audio'] != str(ncm_path)
        assert Path(ncm['job']['cover']).read_bytes() == cover
        assert ncm['timed_lines'] == 1 and ncm['job']['lyrics'] == ncm['lyrics']
        assert (await call('mellow_import', audio=str(ncm_path)))['import_id'] == ncm['import_id']
        broken_ncm = folder / 'broken.ncm'
        broken_ncm.write_bytes(b'placeholder')
        job = dict(result['job'], ratio='4:3', output=str(folder / 'test.png'))
        preview = await call('mellow_preview', job=job)
        assert preview['ratio'] == '4:3' and Path(preview['output']).is_file()
        job['output'] = str(folder / 'test.mp4')
        await call('mellow_create_video', job=job, background=False)
        assert Path(job['output']).stat().st_size > 0
        ncm_job = dict(ncm['job'], ratio='4:3', output=str(folder / 'ncm.png'), at=.5)
        preview = await call('mellow_preview', job=ncm_job)
        assert preview['ratio'] == '4:3' and Path(preview['output']).is_file()
        broken = folder / 'broken.mp3'
        broken.write_bytes(b'invalid')
        for bad in (str(broken), str(broken_ncm), str(path.with_suffix('.lrc')),
                    'https://example.org/test.wav'):
            assert (await client.call_tool('mellow_import', {'audio': bad})).isError


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        asyncio.run(check(Path(tmp)))
    print('mellow_import OK')
