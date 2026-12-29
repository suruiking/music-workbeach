"""Interaction and resize checks for the editor in a fresh browser profile."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os, tempfile

base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
folder=Path(tempfile.gettempdir())/'mellow-layout'
folder.mkdir(exist_ok=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel=os.getenv('BROWSER','msedge'))
    page=b.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base+'one/?mode=quick')
    page.wait_for_selector('#cards canvas')
    page.wait_for_function("document.querySelector('#cover').naturalWidth && document.querySelector('#audio').readyState>=2")
    assert page.locator('#rail [data-go]:visible').count()==3
    page.screenshot(path=folder/'quick.png')
    page.click('#pro')
    assert page.locator('#rail [data-go]:visible').count()==7
    page.screenshot(path=folder/'pro.png')
    for key in ['files','lyrics','audio','background','effects','credit','templates']:
        page.click('#nav-'+key)
        assert page.is_visible('#pane-'+key)
        assert page.locator('.settings:visible').count()==1
    page.click('[data-template=vinyl]')
    page.click('[data-look=dream]')
    page.click('#undo')
    assert page.input_value('#fx-look')=='plain'
    assert page.input_value('#template')=='vinyl'
    page.click('#redo')
    assert page.input_value('#fx-look')=='dream'
    page.click('#quick')
    assert page.input_value('#template')=='vinyl'
    page.click('#pro')
    box=page.locator('#timeline-wave').bounding_box()
    page.mouse.move(box['x']+box['width']*.2,box['y']+15)
    page.mouse.down()
    page.mouse.move(box['x']+box['width']*.75,box['y']+15,steps=6)
    page.mouse.up()
    assert abs(page.evaluate("document.querySelector('#audio').currentTime")-24)<.15
    page.click('#save')
    page.wait_for_function("location.search.includes('id=')")
    page.reload()
    page.wait_for_selector('#cards canvas')
    assert page.input_value('#fx-look')=='dream'
    assert page.input_value('#template')=='vinyl'
    for w,h in [(1280,720),(1024,768),(840,920),(390,844),(320,640)]:
        page.set_viewport_size(dict(width=w,height=h))
        for mode in ['quick','pro']:
            page.click('#'+mode)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(w,mode)
            for ratio in ['9:16','16:9']:
                page.select_option('#aspect-ratio',ratio)
                rect=page.locator('#preview').bounding_box()
                assert rect['width']>100 and rect['height']>100 and rect['x']>=0,(w,mode,rect)
            page.screenshot(path=folder/(mode+str(w)+'.png'))
    assert not errors,errors
    print('workspace passed')
    b.close()
