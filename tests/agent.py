"""Integration test with a real CLI process, MCP client and browser encoder."""
import asyncio
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from ncm_builder import build_ncm

CMD = [sys.executable, '-B', '-X', 'utf8', str(ROOT / 'mellow.py')]


async def check(folder):
    def cli(*args, code=0):
        r = subprocess.run([*CMD, *args], cwd=ROOT, capture_output=True, encoding='utf8', timeout=60)
        assert r.returncode == code, (r.stdout[:500], r.stderr[:500])
        return json.loads(r.stdout)

    assert cli('search', '--folder', 'media', 'demo')['matches'][0]['has_lyrics']
    png = folder / '预览 图.png'
    result = cli('preview', '--song', 'demo', '--folder', 'media', '--cover',
                 'media/projects/mellow-coast/cover.png', '--save-project', '--output', png,
                 '--template', 'vinyl', '--ratio', '9:16', '--start', '5', '--end', '6', '--fps', '24')
    assert png.read_bytes()[:4] == b'\x89PNG' and result['translated'] > 0
    assert 'error' in cli('preview', '--demo', '--output', png, code=1)
    assert 'error' in cli('create', '--demo', '--start', '6', code=1)
    params = StdioServerParameters(command=CMD[0], args=[*CMD[1:], 'mcp'], cwd=str(ROOT))
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        async def call(tool, **kwargs):
            res = await client.call_tool('mellow_' + tool, kwargs)
            assert not res.isError, res.content[0].text[:500]
            return res.structuredContent or json.loads(res.content[0].text)

        assert 'mellow_projects' in {t.name for t in (await client.list_tools()).tools}
        (folder/'broken.ncm').write_bytes(b'placeholder')
        (folder/'example.ncm').write_bytes(build_ncm(
            (ROOT/'media/demo.wav').read_bytes(),
            {'musicName':'NCM MCP 测试','artist':[['测试歌手','1']],'album':'导入测试',
             'format':'wav','duration':32000},
            (ROOT/'media/cover.jpg').read_bytes()))
        (folder/'example.lrc').write_text('[00:00.00]a\n[00:01.00]\n[00:02.00]b')
        match=(await call('search',folder=str(folder),query='example'))['matches'][0]
        assert match['supported'] and match['format']=='ncm' and match['timed_lines']==2, match
        broken=(await call('search',folder=str(folder),query='broken'))['matches'][0]
        assert not broken['supported'] and broken['status']=='needs_project_or_audio', broken
        (folder/'broken.mellow').write_bytes(b'bad')
        found=await call('projects',folder=str(folder))
        assert found['skipped']==1 and found['total']==1 and found['matches'][0]['has_audio']
        assert found['matches'][0]['project']==result['project']
        assert 'ratio' in (await call('options'))['properties']
        assert (await call('search', folder=str(ROOT / 'media'), query='demo'))['total']
        ncm_video = folder / 'ncm.mp4'
        ncm = await call('create_video', background=False, job=dict(
            audio=str(folder/'example.ncm'), start=0, end=1, output=str(ncm_video),
            template='poster', ratio='16:9', fps=24))
        assert (ncm['title'], ncm['artist'], ncm['cover']) == ('NCM MCP 测试', '测试歌手', 'example 封面.jpg'), ncm
        streams = json.loads(subprocess.check_output(
            ['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', ncm_video]))['streams']
        assert {'h264', 'aac'} <= {s['codec_name'] for s in streams}, streams
        video = folder / 'out.mp4'
        job = dict(project=result['project'], output=str(video))
        task = await call('create_video', job=job)
        queued = await call('batch', items=[dict(demo=True, output=str(folder / 'cancel.mp4'))])
        assert (await call('cancel', id=queued['id']))['status'] == 'cancelled'
        for _ in range(120):
            state = await call('status', id=task['id'])
            if state['status'] not in ('queued', 'rendering'):
                break
            await asyncio.sleep(.5)
        assert state['status'] == 'done', state
        assert state['result']['cut'] == {'start':5, 'end':6}
        still = await call('preview', job=dict(project=result['project'], clip='full', output=str(folder/'full.png')))
        assert still['cut'] is None
        probe = subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', video])
        streams = json.loads(probe)['streams']
        assert {s['codec_name'] for s in streams} == {'h264', 'aac'}
        v = next(s for s in streams if s['codec_type']=='video')
        assert (v['width'], v['height'], int(v['nb_frames'])) == (1080,1920,24)
        assert not (folder/'cancel.mp4').exists()
        batch = await call('batch', background=False, items=[
            dict(audio=str(folder/'missing.wav')), dict(demo=True, template='poster', start=2, end=2.5,
                      output=str(folder/'second.mp4'))])
        assert batch['failed'] == 1 and batch['results'][1]['bytes'] > 0
        print('CLI + MCP + project round trip + MP4 + cancellation OK')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as path:
        asyncio.run(check(Path(path)))
