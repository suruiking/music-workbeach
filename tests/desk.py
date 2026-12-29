from pathlib import Path
from playwright.sync_api import sync_playwright
import os

root=Path(__file__).resolve().parents[1]
(root/'exports').mkdir(exist_ok=True)
base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(viewport={'width':1360,'height':820})
    page.set_default_timeout(6500)
    errors=[]
    page.on('pageerror',lambda e:(errors.append(str(e)),print('JS',e)))
    page.goto(base)
    page.wait_for_selector('#start-add')
    page.wait_for_timeout(500)
    def snap(name):
        page.screenshot(path=root/'exports'/('desk-'+name+'.png'))
    snap('start')
    page.route('**/api/music/scan',lambda r:r.fulfill(json={'tracks':[], 'root':'Test'}))
    page.click('#nav-music')
    panel=page.frame_locator('#resources')
    panel.locator('#music-query').wait_for()
    assert page.url.endswith('?new=1#music')
    panel.locator('#close-panel').click()
    page.click('#nav-settings')
    panel.locator('#default-ratio').select_option('3:4')
    panel.locator('#close-panel').click()
    assert page.input_value('#aspect-ratio')=='3:4'
    page.click('[data-template=vinyl]')
    with page.expect_file_chooser() as picker:
        page.click('#start-add')
    picker.value.set_files([root/'media/demo.wav',root/'media/demo.lrc',root/'media/projects/mellow-coast/cover.png'])
    page.wait_for_url('**/one/?id=*')
    page.wait_for_selector('#cards canvas')
    assert page.input_value('#template')=='vinyl'
    assert page.input_value('#aspect-ratio')=='3:4'
    page.click('#nav-library')
    panel.locator('#projects .row').wait_for()
    assert panel.locator('#projects .row').count()==1
    snap('projects')
    panel.locator('#close-panel').click()
    page.click('#nav-files')
    page.click('#queueAdd')
    panel.locator('#jobs .row').wait_for()
    panel.locator('#close-panel').click()
    page.click('#nav-queue')
    assert panel.locator('#jobs .row').count()==1
    panel.locator('#close-panel').click()
    page.click('#back-studio')
    page.wait_for_selector('#start-add')
    page.set_viewport_size({'width':390,'height':844})
    snap('small')
    page.click('#nav-library')
    panel.locator('#projects .row').wait_for()
    assert panel.locator('body').evaluate('(e)=>e.scrollWidth<=innerWidth')
    panel.locator('#close-panel').click()
    page.click('#start-demo')
    page.wait_for_selector('#preview')
    page.set_viewport_size({'width':1280,'height':800})
    page.click('#back-studio')
    page.wait_for_selector('#start-add')
    page.evaluate('''async()=>{
      const data=new DataTransfer();
      for(const ext of ['wav','lrc']){
        const response=await fetch('../media/demo.'+ext);
        data.items.add(new File([await response.blob()],'Drop.'+ext,{type:ext==='wav'?'audio/wav':'text/plain'}));
      }
      document.querySelector('#start-card').dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
    }''')
    page.wait_for_url('**/one/?id=*')
    page.wait_for_selector('#cards canvas')
    assert '8 句' in page.inner_text('#lyric-details')
    assert page.input_value('#aspect-ratio')=='3:4'
    assert not errors,errors
    print('Studio file picker, drop, project, mode, queue and example OK')
    browser.close()
