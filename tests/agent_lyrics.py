"""Exercise the MCP lyrics tool and offline preview/export without remote music."""
import asyncio
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import mellow_mcp as m


async def run(folder):
    sample = dict(songId=12345, title='Test', artist='Me', album='', warning='',
                  lrc='[00:00.100]<00:00.100>test\n[00:01.200]test\n[00:02.000]end',
                  tlyric='[00:00.100]测试\n[00:02.500]错位')
    with patch.object(m, '__file__', str(folder/'mellow_mcp.py')), patch.object(
            m.lyrics_link, 'fetch', return_value=sample) as fetch:
        (folder/'one').mkdir()
        for f in ['agent_lyrics.cjs','one/lyrics.js']:
            (folder/f).write_bytes((ROOT/f).read_bytes())
        data = json.loads((await m.server.call_tool('mellow_extract_lyrics', {'link':12345}))[0].text)
        fetch.assert_called_once_with('12345')
        assert (data['lyrics'], data['translated'], data['missing']) == (3,2,1)
        path = Path(data['lyrics_path'])
        text = path.read_text('utf8')
        assert text.count('测试')==2 and '错位' not in text and '<00:00.100>' in text
        sample['tlyric']=''
        mono = json.loads((await m.server.call_tool('mellow_extract_lyrics', {'link':'12345'}))[0].text)
        assert mono['translated']==0 and mono['lyrics_path']!=str(path)
        tracks = [dict(id=i, name='Test', artists=[dict(name='Me')], duration=5000)
                  for i in (12344,12345)]
        tracks.append(dict(id=12346,name='Test',artists=[dict(name='Other')]))
        with patch.object(m.lyrics_link,'_fetch_json',return_value={'result':{'songs':tracks}}):
            ambiguous=m.mellow_netease_search('Test','Me',limit=1)
            assert ambiguous['total']==2 and ambiguous['songId'] is None
            sample['tlyric']='[00:00.100]测试\n[00:02.000]结束'
            fetch.side_effect=lambda sid: dict(sample,lrc=sample['lrc'].replace('02.000','02.001')) if sid=='12344' else sample
            found=m.mellow_netease_search('Test','Me',local_lrc=str(path))
            assert found['songId']=='12345' and found['matches'][0]['comparison']['matched_lines']==2
    png = folder/'preview.png'
    info = await m.mellow_preview(m.Job(demo=True, lyrics=str(path), save_project=True,
                                        start=0,end=3,at=1,output=str(png)))
    assert info['song_id']=='12345' and info['translated']==2 and info['lyrics']==3, info
    mp4=folder/'test.mp4'
    await m.mellow_create_video(m.Job(project=info['project'],output=str(mp4)),background=False)
    assert mp4.stat().st_size>1000
    print('MCP lyrics, timed merge, preview, saved project and MP4 OK')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        asyncio.run(run(Path(tmp)))
