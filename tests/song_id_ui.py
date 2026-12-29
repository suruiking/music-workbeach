"""Offline ID matching checks. All provider requests are intercepted."""
import io, os, wave
from playwright.sync_api import sync_playwright

base = os.getenv("MELLOW_URL", "http://127.0.0.1:53033/")
wav = io.BytesIO()
with wave.open(wav, "wb") as f:
    f.setparams((1, 2, 16000, 0, "NONE", ""))
    f.writeframes(b"\0\0" * 48000)
calls, paid, errors = [], [], []

def lyrics(route):
    key = route.request.post_data_json["link"]
    calls.append(key)
    route.fulfill(json=dict(songId=int(key), title="Test", lrc="[00:01]A\n[00:02]B",
                            tlyric="[00:01]甲\n[00:02]乙" if key=="123" else ""))

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page()
    page.set_default_timeout(6000)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.route("**/api/lyrics/link",lyrics)
    page.route("**/api/translate",lambda r: (paid.append(1),r.abort()))
    page.goto(base)
    page.wait_for_selector("#cards canvas")
    page.evaluate("sessionStorage.mellowCN='yes'")
    assert page.evaluate("SmartLyrics.detectId('https://music.163.com/#/song?id=123&x=5')")=="123"
    assert page.evaluate("SmartLyrics.detectId('2025 - 1000.mp3')")==""
    assert page.evaluate("SmartLyrics.detectId('网易云ID=123')")=="123"
    page.set_input_files("#desk-import",[
        dict(name="local.wav",mimeType="audio/wav",buffer=wav.getvalue()),
        dict(name="local.lrc",mimeType="text/plain",
             buffer="[netease_id:123]\n[00:01.100]<00:01.100>A\n[00:01.100]已有\n[00:02.100]B".encode())])
    page.wait_for_url("**/one/?id=*")
    page.wait_for_selector("#saved:text('已从本机恢复')")
    data=page.evaluate("async()=> (await Library.run('projects','getAll'))[0]")
    assert data["songId"]=="123"
    assert [l["translation"] for l in data["lyrics"]]==["已有","乙"]
    assert data["lyrics"][0]["cues"] and data["lyrics"][1]["time"]==2.1
    page.goto(base)
    page.wait_for_selector("#cards canvas")
    page.set_input_files("#desk-import",dict(name="demo [netease_id=456].wav",mimeType="audio/wav",buffer=wav.getvalue()))
    page.wait_for_url("**/one/?id=*")
    page.wait_for_selector("#saved:text('已从本机恢复')")
    page.click('#nav-lyrics')
    page.click("#smart")
    assert "456" in page.inner_text("#bound-id")
    assert "句" in page.inner_text("#smart-detail")
    page.click('#smart-manual summary')
    page.fill("#lyric-link","123")
    page.press("#lyric-link","Enter")
    page.wait_for_selector("#bound-id:text('123')")
    page.click("#smart-dialog [data-close]")
    page.click("#save")
    page.wait_for_selector("#saved:text('已保存')")
    page.reload()
    page.click('#nav-lyrics')
    page.click("#smart")
    assert "123" in page.inner_text("#bound-id")
    page.click('#smart-manual summary')
    page.click("#forget-id")
    page.click("#smart-dialog [data-close]")
    page.click("#save")
    page.wait_for_selector("#saved:text('已保存')")
    page.reload()
    page.click('#nav-lyrics')
    page.click("#smart")
    assert "未关联" in page.inner_text("#bound-id")
    assert calls==["123","456","123"],calls
    assert not paid and not errors,(paid,errors)
    browser.close()
print("song id UI passed")
