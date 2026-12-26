"""Run with a local HTTP server at the repository root, Playwright and ffprobe."""
import io,wave,math,array,json,subprocess,os,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
tmp=Path(tempfile.gettempdir())
def sample(name):
    audio=io.BytesIO()
    with wave.open(audio,'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(22050)
        f.writeframes(array.array('h',(int(4000*math.sin(i*2*math.pi*440/22050)) for i in range(44100))).tobytes())
    return dict(name=name+'.wav',mimeType='audio/wav',buffer=audio.getvalue())
with sync_playwright() as pw:
    b=pw.chromium.launch(channel=os.getenv('BROWSER','chrome'),headless=True)
    page=b.new_page(viewport={'width':1366,'height':920})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e:(errors.append(str(e)),print(e,flush=True)))
    page.on('console',lambda m: print(m.text,flush=True) if m.type=='error' else None)
    page.goto(base)
    page.wait_for_selector('#strip canvas')
    page.screenshot(path=tmp/'mellow-home.png')
    page.click('[data-key=vinyl]')
    page.set_input_files('#files',[sample('Artist - Demo'),dict(name='Artist - Demo.lrc',mimeType='text/plain',buffer=b'[00:00.000]<00:00.000>A<00:00.550>B\n[00:00.000]Hello\n[00:01.500]C')])
    page.wait_for_url('**/one/?id=*')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
    assert page.input_value('#template')=='vinyl'
    assert page.inner_text('#lyric-details').endswith('2 句')
    page.click('#edit')
    page.click('#late')
    page.click('#applyWords')
    page.click('#clip')
    page.fill('#from','0.5')
    page.fill('#to','1.5')
    page.click('#applyCut')
    page.fill('#title','My song')
    page.click('#save')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
    page.reload()
    page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
    assert page.input_value('#title')=='My song'
    page.screenshot(path=tmp/'mellow-edit.png')
    page.click('#edit')
    assert '00:00.650' in page.input_value('#lines input[type=text] >> nth=0')
    page.click('#words [data-close]')
    page.click('#publish')
    with page.expect_download() as dl:page.click('#png')
    assert dl.value.path().stat().st_size>10000
    page.click('#share [data-close]')
    page.click('#home')
    page.wait_for_selector('#projects .row')
    with page.expect_download() as dl:page.click('text=备份 >> nth=0')
    pack=tmp/'Mellow-test.mellow'
    dl.value.save_as(pack)
    page.set_input_files('#files',[str(pack)])
    page.wait_for_url('**/one/?id=*')
    page.click('#home')
    page.wait_for_function("document.querySelectorAll('#projects .row').length===2")
    page.set_input_files('#files',[sample('A'),sample('B')])
    page.wait_for_function("document.querySelectorAll('#projects .row').length===4")
    page.check('#all')
    page.click('#batch')
    page.check('[value="9:16"]')
    page.select_option('#fps','24')
    page.click('#submit')
    page.click('#run')
    page.wait_for_function("document.querySelector('#run').disabled && document.querySelector('#pause').disabled || !!document.querySelector('#jobs .row small')?.innerText.includes('失败')",timeout=180000)
    print(page.inner_text('#jobs'),flush=True)
    page.wait_for_function("document.querySelectorAll('#jobs .primary').length===8",timeout=15000)
    for i in range(8):
        with page.expect_download() as dl:page.locator('#jobs .primary').nth(i).click()
        file=dl.value
        data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(file.path())]))
        video=next(s for s in data['streams'] if s['codec_name']=='h264')
        audio=next(s for s in data['streams'] if s['codec_name']=='aac')
        frames=24 if 'Demo' in file.suggested_filename else 48
        assert int(video['nb_frames'])==frames and abs(float(audio['duration'])-frames/24)<.06
        assert video['width']==(1080 if '9x16' in file.suggested_filename else 1920)
    page.set_viewport_size({'width':390,'height':844})
    page.goto(base)
    page.wait_for_selector('#strip canvas')
    page.screenshot(path=tmp/'mellow-mobile.png')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors
    print("passed",flush=True)
