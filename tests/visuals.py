"""Check four layouts at all ratios and encode short demo clips with effects."""
import os, subprocess, json, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
folder=Path(tempfile.gettempdir())/'mellow-fx'
folder.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel=os.getenv('BROWSER','chrome'))
    page=browser.new_page(viewport={'width':1400,'height':950})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e:(errors.append(str(e)),print(e,flush=True)))
    page.goto(base+'one/?demo=1')
    page.wait_for_function('!document.body.inert')
    page.click('#pro')
    page.click('#nav-credit')
    page.fill('#fx-credit','@MELLOW')
    page.click('#nav-templates')
    page.click('[data-look=auto]')
    assert page.is_checked('#fx-theme')
    page.click('#save')
    page.wait_for_selector("#saved:text('已保存')")
    page.reload()
    page.wait_for_selector("#saved:text('已从本机恢复')")
    assert page.input_value('#fx-credit')=='@MELLOW' and page.is_checked('#fx-theme')
    for i,(template,look) in enumerate([('classic','dream'),('vinyl','film'),('poster','ice'),('loop','cinema')]):
        page.click('#pro')
        page.click('#clip')
        start=8+i*4
        page.fill('#from',str(start))
        page.fill('#to',str(start+4))
        page.click('#applyCut')
        page.evaluate("t=>document.querySelector('#audio').currentTime=t",start+1.6)
        page.wait_for_timeout(250)
        page.click('#nav-templates')
        page.click('#builtin')
        page.click('[data-template="'+template+'"]')
        page.click('[data-look='+look+']')
        page.click('#nav-effects')
        page.select_option('#fx-in','title' if i==0 else 'none')
        page.select_option('#fx-out','title' if i==3 else 'none')
        for ratio in ['9:16','3:4','4:3','16:9']:
            page.select_option('#aspect-ratio',ratio)
            assert page.evaluate("""()=>{const c=document.querySelector('#ratio-preview');
                return !c.hidden && c.getContext('2d').getImageData(0,0,32,32).data.some((v,i)=>i%4!==3&&v>0)}""")
            page.locator('#preview').screenshot(path=folder/(template+ratio.replace(':','x')+'.png'))
        page.click('#export')
        page.select_option('#export-fps','30')
        with page.expect_download(timeout=90000) as dl:
            page.click('#export-start')
        path=folder/(str(i)+'.mp4')
        dl.value.save_as(path)
        video,audio=sorted(json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)]))['streams'],key=lambda s:s['codec_type'],reverse=True)
        assert video['codec_name']=='h264' and int(video['nb_frames'])==120
        assert audio['codec_name']=='aac' and abs(float(audio['duration'])-4)<.06
        page.click('#export-cancel')
        print(template,'passed',flush=True)
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors,errors
    browser.close()
print(folder)
