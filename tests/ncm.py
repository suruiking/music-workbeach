"""Browser acceptance test for local .ncm import.

Requires a server started with python launch.py, plus Playwright, Chrome and
FFmpeg. Set MELLOW_URL when testing a server on another address. The test builds
its own short NCM files, so it contains no copyrighted music.
"""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT))

from ncm_builder import build_ncm

base = os.getenv('MELLOW_URL', 'http://127.0.0.1:53033/')
cover = (ROOT / 'media' / 'cover.jpg').read_bytes()


def tone(tmp, name, title, artist):
    target = Path(tmp) / name
    subprocess.run([
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
        '-i', 'sine=frequency=440:duration=1.5', '-ac', '1', '-c:a', 'libmp3lame',
        '-b:a', '96k', '-metadata', 'title=' + title, '-metadata', 'artist=' + artist,
        str(target),
    ], check=True)
    return target.read_bytes()


with tempfile.TemporaryDirectory() as tmp:
    ncm = build_ncm(tone(tmp, 'one.mp3', '内嵌旧歌名', '内嵌旧歌手'), {
        'musicName': 'NCM 集成测试', 'artist': [['MELLOW 测试', '1']], 'album': '离线解密',
        'format': 'mp3', 'duration': 1500,
    }, cover)
    replacement = build_ncm(tone(tmp, 'two.mp3', '内嵌另一首歌', '内嵌另一歌手'), {
        'musicName': 'NCM 替换测试', 'artist': [['新歌手', '2']], 'album': '替换专辑',
        'format': 'mp3', 'duration': 1500,
    }, cover)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv('BROWSER', 'chrome'), headless=True)
        page = browser.new_page(viewport={'width': 1366, 'height': 920})
        page.set_default_timeout(20000)
        errors, dialogs = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: (dialogs.append(dialog.message), dialog.accept()))
        page.goto(base)
        page.wait_for_selector('#strip canvas')

        invalid = page.evaluate("""async()=>{
          const response=await fetch('/api/ncmdump',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Mellow-Ncm':'1'},body:new Blob([new Uint8Array([1,2,3])])});
          return [response.status,(await response.json()).error];
        }""")
        assert invalid[0] == 422 and 'NCM' in invalid[1], invalid

        page.set_input_files('#files', [{
            'name': '原始文件名.ncm', 'mimeType': 'application/octet-stream', 'buffer': ncm,
        }])
        page.wait_for_url('**/one/?id=*')
        page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
        assert page.input_value('#title') == 'NCM 集成测试'
        assert page.input_value('#artist') == 'MELLOW 测试'
        assert page.inner_text('#audio-name') == '原始文件名.mp3'
        assert page.inner_text('#cover-name') == '原始文件名 封面.jpg'
        assert '960 × 960' in page.inner_text('#cover-details')
        page.wait_for_function("document.querySelector('#audio').duration>1.4")
        page.screenshot(path=str(Path(tempfile.gettempdir()) / 'mellow-ncm.png'))

        page.reload()
        page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
        assert page.input_value('#title') == 'NCM 集成测试'
        assert page.inner_text('#audio-name') == '原始文件名.mp3'
        assert page.inner_text('#cover-name') == '原始文件名 封面.jpg'

        page.set_input_files('#file-audio', [{
            'name': '替换.ncm', 'mimeType': 'application/octet-stream', 'buffer': replacement,
        }])
        page.wait_for_function("document.querySelector('#title').value==='NCM 替换测试'")
        assert page.input_value('#artist') == '新歌手'
        assert page.inner_text('#audio-name') == '替换.mp3'
        assert not errors, errors
        browser.close()
        print('NCM browser import passed', flush=True)
