"""Verify the same composition is used for editing, saved projects and encoding."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('MELLOW_URL', 'http://127.0.0.1:53033/')
folder = Path(tempfile.gettempdir()) / 'mellow-framing'
folder.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.getenv('BROWSER', 'chrome'))
    page = browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror',lambda e:(errors.append(str(e)),print(e,flush=True)))
    page.goto(base+'one/?mode=quick')
    page.wait_for_selector('#quick-blur')
    page.focus('#quick-blur')
    page.keyboard.press('Home')
    assert page.input_value('#frame-blur')=='0'
    assert page.input_value('#fx-power')=='55'
    page.click('#pro')
    page.click('#nav-background')
    page.click('#framing-panel summary')
    assert page.input_value('#frame-blur')=='0'
    page.focus('#frame-blur')
    page.keyboard.press('End')
    page.click('#quick')
    assert page.input_value('#quick-blur')=='50'
    page.select_option('#aspect-ratio','3:4')
    assert page.input_value('#quick-blur')=='32'
    page.select_option('#aspect-ratio','16:9')
    page.click('#save')
    page.wait_for_function("location.search.includes('id=')")
    page.reload()
    page.wait_for_selector('#quick-blur')
    assert page.input_value('#quick-blur')=='50'
    page.screenshot(path=folder/'quick.png')
    page.goto(base+'one/?mode=quick&template=loop')
    page.wait_for_selector('#cards canvas')
    page.click('#framing-panel summary')
    page.click('[data-fit=blur]')
    page.select_option('#frame-motion','still')
    page.click('#framing-panel summary')
    page.wait_for_selector('#quick-blur')
    assert page.inner_text('#quick-blur-label')=='边缘模糊'
    page.click('#framing-panel summary')
    page.wait_for_function("document.querySelector('#preview').classList.contains('adjust-frame')")
    page.screenshot(path=folder/'panel.png')
    box = page.locator('#preview').bounding_box()
    x,y = box['x']+box['width']/2,box['y']+box['height']/2
    page.mouse.move(x,y)
    page.mouse.wheel(0,-80)
    page.wait_for_function("document.getElementById('frame-zoom').value==='105'")
    page.mouse.down()
    page.mouse.move(x+box['width']*.1,y-20,steps=4)
    page.mouse.up()
    assert page.input_value('#frame-x')=='10'
    page.select_option('#aspect-ratio','3:4')
    assert page.input_value('#frame-zoom')=='100'
    page.click('[data-fit=contain]')
    page.select_option('#frame-motion','beat')
    page.select_option('#aspect-ratio','16:9')
    assert page.input_value('#frame-zoom')=='105'
    page.click('#save')
    page.wait_for_function("location.search.includes('id=')")
    page.reload()
    page.wait_for_selector('#cards canvas')
    assert page.input_value('#frame-x')=='10'
    page.click('#framing-panel summary')
    page.dblclick('#preview')
    assert page.input_value('#frame-x')=='0'
    page.click('#undo')
    assert page.input_value('#frame-x')=='10'
    page.click('#pro')
    page.click('#nav-background')
    assert page.is_visible('#frame-motion')
    for template in ['classic','vinyl','poster']:
        page.click('#nav-templates')
        page.click('[data-template='+template+']')
        page.click('#nav-background')
        page.click('[data-fit=blur]')
        assert not page.is_visible('#frame-motion')
        page.click('[data-fit=contain]')
        page.click('#frame-reset')
    page.click('#nav-templates')
    page.click('[data-template=loop]')
    page.select_option('#aspect-ratio','3:4')
    assert page.input_value('#frame-motion')=='beat'
    page.click('#clip')
    page.fill('#from','4')
    page.fill('#to','5')
    page.click('#applyCut')
    page.click('#export')
    page.select_option('#export-fps','30')
    with page.expect_download(timeout=45000) as dl:
        page.click('#export-start')
    out = folder/'framed.mp4'
    dl.value.save_as(out)
    streams = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(out)]))['streams']
    video = next(s for s in streams if s['codec_name']=='h264')
    assert (video['width'], video['height'], int(video['nb_frames'])) == (1080,1440,30)
    assert any(s['codec_name']=='aac' for s in streams)
    assert not errors,errors
    print('framing passed',folder)
    browser.close()
