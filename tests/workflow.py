"""Local library, repeat translations, presets and batch queue. Synthetic media only."""
import io, os, time, wave
from playwright.sync_api import sync_playwright

base = os.getenv("MELLOW_URL", "http://127.0.0.1:53033/")
audio = io.BytesIO()
with wave.open(audio, "wb") as f:
    f.setparams((1, 2, 16000, 0, "NONE", ""))
    f.writeframes(b"\0\0" * 16000 * 61)
lyrics = "[00:02]unit A\n[00:02]甲\n[00:06]unit B\n[00:06]乙\n[00:32]unit A\n[00:36]unit B"
tracks = []
for i in range(2):
    name = f"Test - Local{i}"
    tracks.append(dict(name=name+".wav", size=len(audio.getvalue()), modified=int(time.time()*1000)-i*86400000*2,
                       audio=dict(name=name+".wav", id=str(i), mime="audio/wav"),
                       hasLyrics=True, extras=[dict(name=name+".lrc", id="lrc")]))
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.getenv("BROWSER", "chrome"))
    page = browser.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/music/scan", lambda r: r.fulfill(json=dict(root="Test", tracks=tracks)))
    page.route("**/api/music/file?*", lambda r: r.fulfill(
        body=lyrics.encode() if r.request.url.endswith("lrc") else audio.getvalue()))
    page.goto(base)
    page.click("#nav-music")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    panel.wait_for_function("document.querySelectorAll('.lyric-tag').length===2 && [...document.querySelectorAll('.lyric-tag')].every(e=>e.textContent==='双语歌词')")
    assert "01:01" in panel.inner_text("#local-tracks")
    assert panel.evaluate("""() => SmartLyrics.fillRepeats([
      {original:'x',translation:'a'},{original:'x',translation:'b'},{original:'x',translation:''}
    ])[2].translation===''""")
    assert panel.locator(".fresh").count() == 1
    panel.fill("#music-query", "missing")
    assert panel.is_visible("#music-empty")
    panel.fill("#music-query", "Local0")
    assert panel.locator("#local-tracks .row:visible").count() == 1
    panel.click("#local-tracks .row:visible button")
    page.wait_for_selector("#saved:text('已从本机恢复')")
    page.set_input_files("#file-lyric", dict(name="conflict.lrc",mimeType="text/plain",
        buffer=(lyrics+"\n[00:40]word\n[00:40]甲\n[00:45]word\n[00:45]乙\n[00:50]word").encode()))
    page.wait_for_function("document.querySelector('#lyric-details').textContent.includes('7 句')")
    page.click('#nav-lyrics')
    page.click("#edit")
    page.click("#review-repeats")
    page.locator(".repeat-options button").last.click()
    page.click("#applyWords")
    page.wait_for_selector("#smart-status:text('已有译文')")
    page.click('#pro')
    page.click("#clip")
    page.click("#chorus")
    page.wait_for_selector("#cutHint:text('推测副歌')")
    page.click("#applyCut")
    page.click('#nav-lyrics')
    page.select_option("#lyric-motion", "lift")
    page.click('#nav-lyrics')
    page.select_option("#lyric-font", "kai")
    page.once("dialog", lambda d: d.accept("Test style"))
    page.click('#nav-templates')
    page.click('#personal')
    page.click("#save-style")
    page.click('#nav-lyrics')
    page.select_option("#lyric-font", "mono")
    page.click('#nav-templates')
    page.click('#personal')
    page.click("#use-style")
    assert page.input_value("#lyric-font") == "kai"
    page.click("#back-studio")
    page.click("#nav-music")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    panel.wait_for_selector("#local-tracks button:text('继续编辑')")
    panel.check("#music-all")
    panel.click("#music-batch")
    panel.wait_for_selector("#setup[open]")
    assert panel.locator("#projects .row").count() == 2
    panel.select_option("#preset", label="我的 · Test style")
    panel.click("#submit")
    panel.wait_for_function("document.querySelectorAll('#jobs .row').length===2")
    assert panel.evaluate("""async()=> (await Library.run('jobs','getAll')).every(j=>j.project.settings['lyric-motion']==='lift')""")
    page.goto(base)
    page.click("#nav-music")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    panel.wait_for_selector("#local-tracks button:text('继续编辑')")
    panel.check("#music-all")
    panel.click("#music-import")
    panel.wait_for_selector("#library")
    assert panel.locator("#projects .row").count() == 2
    assert not panel.is_visible("#setup")
    # The secondary format is a filename-only scan record. No audio request is needed.
    tracks[:] = [dict(name="Test - Local0.ncm", size=20, modified=9),
                 dict(name="Test - Local1.ncm", size=21, modified=10)]
    page.goto(base)
    page.click("#nav-music")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    panel.wait_for_function("document.querySelectorAll('#local-tracks .resume').length===2")
    first = panel.locator("#local-tracks .row").first
    assert first.locator(".duration").inner_text() == "01:01"
    assert first.locator(".lyric-tag").inner_text() == "双语歌词"
    first.locator(".project-link").click()
    panel.select_option("#link-target", "none")
    panel.click("#link-save")
    assert first.locator(".duration").inner_text() == "—"
    first.locator(".project-link").click()
    project_id = panel.evaluate("async()=> (await Library.run('projects','getAll')).find(p=>p.name==='Local0').id")
    panel.select_option("#link-target", project_id)
    panel.click("#link-save")
    page.reload()
    page.wait_for_selector("#resource-drawer[open]")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    first=panel.locator("#local-tracks .row").first
    panel.wait_for_selector(".project-link:text('手动关联')")
    first.locator(".resume").click()
    page.wait_for_url("**/one/?id="+project_id)
    tracks[:] = [dict(name="Other - Display.ncm",size=300,modified=2,
                     catalog=dict(songId="123456",duration=212.236,album="Test record"))]
    page.goto(base)
    page.click("#nav-music")
    panel=page.query_selector("#resources").content_frame()
    panel.wait_for_selector("#music-query")
    panel.wait_for_selector("#local-tracks .duration:text('03:32')")
    panel.fill("#music-query","123456")
    assert panel.locator("#local-tracks .row:visible").count()==1
    assert "Test record" in panel.inner_text("#local-tracks")
    assert not errors, errors
    browser.close()
print("workflow passed")
