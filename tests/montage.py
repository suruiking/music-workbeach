"""Exercise rhythmic photo cuts, cancellation and retry with bundled demo assets."""
import subprocess,os,json
from playwright.sync_api import sync_playwright
from pathlib import Path
base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
with sync_playwright() as pw:
    b=pw.chromium.launch(channel=os.getenv('BROWSER','chrome'),headless=True)
    page=b.new_page()
    page.set_default_timeout(20000)
    page.on('pageerror',lambda e:print(e,flush=True))
    page.goto(base+'one/?template=loop')
    page.click('#match')
    page.click('#sample')
    page.click('#lookup')
    page.click('#matches button')
    page.wait_for_selector('#catalog',state='hidden')
    assert page.inner_text('#cover-name')=='目录封面'
    art=page.evaluate("""async()=>Array.from(new Uint8Array(await (await Library.sleeve('Test','MELLOW')).arrayBuffer()))""")
    page.set_input_files('#slides',[dict(name='a.jpg',mimeType='image/jpeg',buffer=bytes(art)),dict(name='b.jpg',mimeType='image/jpeg',buffer=Path('media/cover.jpg').read_bytes())])
    page.wait_for_selector('#speed')
    page.select_option('#speed','1.5')
    page.click('#save')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
    page.reload()
    page.wait_for_selector('#speed')
    assert page.input_value('#speed')=='1.5'
    print(page.inner_text('#slide-count'),flush=True)
    page.click('#home')
    page.check('#all')
    page.click('#batch')
    page.select_option('#autoLength','15')
    page.click('#submit')
    page.click('#run')
    page.wait_for_function("document.querySelector('#jobs small').textContent.includes('逐帧')")
    page.click('#jobs button')
    page.wait_for_function("document.querySelector('#jobs small').textContent.includes('已取消')")
    page.click('#jobs button')
    page.wait_for_selector('#jobs .primary',timeout=120000)
    with page.expect_download() as dl:page.click('#jobs .primary')
    src=dl.value.path()
    data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(src)]))
    assert next(s for s in data['streams'] if s['codec_name']=='h264')['nb_frames']=='450'
    samples=subprocess.check_output(['ffmpeg','-v','error','-i',str(src),'-vf','fps=2,crop=300:300:800:400,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-'])
    assert max(samples[::3])-min(samples[::3])>25
    print('passed')
