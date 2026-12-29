"""Isolated local server and fresh browser. Optional live lookup with a local LRC."""
import io
import sys
import threading
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import launch

live = len(sys.argv)>1
raw = Path(sys.argv[1]).read_bytes() if live else b'[00:01]One\n[00:02]Two'
audio = io.BytesIO()
with wave.open(audio,'wb') as w:
    w.setparams((1,2,8000,0,'NONE',''))
    w.writeframes(bytes(192*16000))
errors, paid, queries = [], [], []

def search(route):
    queries.append(route.request.post_data_json)
    route.fulfill(json=dict(matches=[dict(songId=i,artist='Dua Lipa',title='Go Easy',
        album='Version '+i,exact=True,duration=191.5) for i in ('111','222')],
        songId=None, exact_ids=['111','222']))

def lyrics(route):
    key=route.request.post_data_json['link']
    right=key=='222' and len(queries)==1
    route.fulfill(json=dict(songId=int(key),lrc='[00:01]One\n[00:02]Two' if right else '[00:01]Other',
                            tlyric='[00:01]一\n[00:02]二'))

with launch.LocalServer(('127.0.0.1',0),launch.Handler) as http, sync_playwright() as pw:
    launch.URL='http://127.0.0.1:%d/'%http.server_port
    threading.Thread(target=http.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(channel='msedge',headless=True)
    p=browser.new_page(viewport={'width':1366,'height':768})
    p.set_default_timeout(14000)
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.route('**/api/translate',lambda r:(paid.append(1),r.abort()))
    if not live:
        p.route('**/api/lyrics/search',search)
        p.route('**/api/lyrics/link',lyrics)
    p.goto(launch.URL+'one/?new=1')
    p.wait_for_function('!document.body.inert')
    p.set_input_files('#desk-import',[
        dict(name='Dua Lipa - Go Easy.wav',mimeType='audio/wav',buffer=audio.getvalue()),
        dict(name='Dua Lipa - Go Easy.lrc',mimeType='text/plain',buffer=raw)])
    p.wait_for_url('**/one/?id=*')
    p.click('#nav-lyrics')
    p.click('#smart')
    print(p.inner_text('#smart-dialog'),flush=True)
    assert not p.locator('#lyric-link').is_visible()
    assert not p.locator('#auto-cn').is_visible()
    if live:
        Path('exports').mkdir(exist_ok=True)
        p.locator('#smart-dialog').screenshot(path='exports/smart-before.png')
    p.click('#lookup-song')
    p.wait_for_function("!document.querySelector('#lookup-song').disabled")
    print(p.inner_text('#lookup-status'),errors,flush=True)
    assert ('39 句译文' if live else '2 句译文') in p.inner_text('#lookup-status')
    assert p.inner_text('#bound-id')=='未关联'
    if not live:
        assert queries==[dict(title='Go Easy',artist='Dua Lipa')]
        p.click('#lookup-song')
        p.on('dialog',lambda dialog:dialog.accept())
        p.click('#lookup-results button:last-child')
        p.wait_for_selector('#bound-id:text("222")')
    else:
        Path('exports').mkdir(exist_ok=True)
        p.locator('#smart-dialog').screenshot(path='exports/song-lookup.png')
    assert not errors and not paid
    browser.close()
    http.shutdown()
    print('Song lookup UI OK')
