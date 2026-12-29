"""Browser check for the NetEase lyric-link dialog. Uses a mocked local API."""
import os
from playwright.sync_api import sync_playwright

base = os.getenv('MELLOW_URL', 'http://127.0.0.1:53033/')
mode = 'success'
requests, headers, dialogs, errors = [], [], [], []
LRC = '[00:01.000]First line\n[00:02.000]Second line'
TLRC = '[00:01.000]第一句\n[00:02.000]第二句'


def mock(route):
    global mode
    body = route.request.post_data_json
    requests.append(body)
    headers.append(route.request.headers.get('x-mellow-lyrics'))
    if mode == 'error':
        route.fulfill(status=422, json={'error': '这首歌暂时没有可提取的时间轴歌词。'})
    else:
        route.fulfill(json={
            'songId': 536622304, 'title': 'Lemon', 'artist': '米津玄師', 'album': 'Lemon',
            'lrc': LRC, 'tlyric': TLRC, 'warning': '',
        })


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.getenv('BROWSER', 'chrome'), headless=True)
    page = browser.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('dialog', lambda dialog: (dialogs.append(dialog.message), dialog.dismiss() if len(dialogs)==1 else dialog.accept()))
    page.route('**/api/lyrics/link', mock)
    page.goto(base + 'one/')
    page.wait_for_function('!document.body.inert')
    page.click('#nav-lyrics')
    page.click('#smart')
    page.wait_for_selector('#smart-dialog[open]')
    page.click('#smart-manual summary')
    page.fill('#lyric-link', 'https://music.163.com/song?id=536622304')
    assert page.inner_text('#fetch-link')=='获取歌词'
    assert not page.locator('#bind-id').count()
    before=page.inner_text('#lyric-details'),page.inner_text('#bound-id')
    page.click('#fetch-link')
    page.wait_for_selector('#link-hint:text("已取消")')
    assert before==(page.inner_text('#lyric-details'),page.inner_text('#bound-id'))
    page.click('#fetch-link')
    page.wait_for_function("document.querySelector('#lyric-details').textContent.includes('双语歌词 · 2 句')")
    assert page.inner_text('#lyric-name') == '网易云 · Lemon.lrc'
    assert requests == [{'link': 'https://music.163.com/song?id=536622304'}]*2
    assert headers == ['1','1']
    assert page.inner_text('#link-hint') == '已替换歌词 · 2 句'
    assert page.input_value('#lyric-link') == ''
    page.click('#smart-dialog [data-close]')
    page.click('#nav-lyrics')
    page.click('#edit')
    assert page.locator('#lines input[placeholder=译文]').evaluate_all('els=>els.map(e=>e.value)') == ['第一句', '第二句']
    page.click('#words [data-close]')

    mode = 'error'
    page.click('#nav-lyrics')
    page.click('#smart')
    page.click('#smart-manual summary')
    page.fill('#lyric-link', 'https://music.163.com/song?id=999')
    page.click('#fetch-link')
    page.wait_for_function("document.querySelector('#link-hint').dataset.error==='true'")
    assert '没有可提取' in page.inner_text('#link-hint')
    assert page.inner_text('#lyric-details') == '双语歌词 · 2 句'
    assert len(dialogs)==2 and all('替换当前歌词' in message for message in dialogs)
    assert not errors, errors
    print('lyrics link UI passed')
    browser.close()
