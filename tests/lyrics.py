"""Local browser checks. Intercept all translation requests without using a paid API."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page()
    page.set_default_timeout(8000)
    errors=[]
    calls=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def mock(route):
        lines=route.request.post_data_json['lines']
        calls.append(lines)
        route.fulfill(json={'translations':['译文'+str(i) for i in range(len(lines))]})
    page.route('**/api/translate',mock)
    page.goto(base)
    page.wait_for_selector("#cards canvas")
    folder=Path('media/projects/hikanzakura')
    if folder.exists():
        song=next(folder.glob('*.mp3'))
        page.set_input_files('#desk-import',song)
        page.wait_for_url('**/one/?id=*')
        page.wait_for_function("document.querySelector('#lyric-details').textContent.includes('双语歌词 · 33')")
        assert not calls
        page.click('#nav-lyrics')
        page.click('#smart')
        assert page.is_disabled('#translate')
        page.click('#smart-dialog [data-close]')
        page.evaluate("""async()=>{
          const p=(await Library.run('projects','getAll'))[0];
          p.lyrics.forEach(l=>l.translation='');
          await Library.run('projects','put',p)
        }""")
        page.reload()
        page.wait_for_function("document.querySelector('#lyric-details').textContent.includes('双语歌词 · 33')")
        assert not calls
    else:
        page.goto(base+'one/')
    def upload(text):
        page.set_input_files('#file-lyric',dict(name='test.lrc',mimeType='text/plain',buffer=text.encode()))
    upload('[ti:Demo]\n[00:00.000]<00:00.000>Test<00:00.700> line\n[00:03.00]Other\n[00:03.00]保留')
    page.wait_for_function("document.querySelector('#smart-status').textContent.includes('1 句缺译')")
    page.click('#nav-lyrics')
    page.click('#smart')
    page.click('#smart-ai summary')
    page.click('#translate')
    page.wait_for_function("document.querySelector('#ai-progress').textContent.includes('已翻译')")
    page.click('#smart-dialog [data-close]')
    assert calls==[['Test line']]
    page.click('#save')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
    page.reload()
    page.click('#nav-lyrics')
    page.click('#edit')
    assert page.locator('#lines input[placeholder=译文]').evaluate_all('els=>els.map(e=>e.value)')==['译文0','保留']
    assert '00:00.700' in page.locator('#lines input[type=text]').first.input_value()
    page.on('dialog',lambda d:d.accept())
    page.locator('#lines button[title=单句翻译]').last.click()
    page.wait_for_function("document.querySelector('#wordHint').textContent.includes('已更新')")
    assert calls[-1]==['Other']
    page.click('#applyWords')
    page.click('#nav-lyrics')
    page.click('#smart')
    page.click('#smart-ai summary')
    page.check('#auto-cn')
    page.click('#smart-dialog [data-close]')
    upload('[00:00]A new verse')
    page.wait_for_function("document.querySelector('#notice').textContent.includes('已翻译')")
    assert calls[-1]==['A new verse']
    upload('[00:00]一段中文')
    page.wait_for_function("document.querySelector('#smart-status').textContent.includes('中文')")
    assert len(calls)==3
    assert not errors,errors
    print('lyrics passed')
    browser.close()
