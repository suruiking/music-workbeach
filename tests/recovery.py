"""Test isolated queue failures and local draft recovery in a fresh browser profile."""
from playwright.sync_api import sync_playwright
import tempfile,os
base=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
with sync_playwright() as pw,tempfile.TemporaryDirectory() as profile:
    def launch():
        return pw.chromium.launch_persistent_context(profile,channel='chrome',headless=True)
    browser=launch()
    p=browser.new_page()
    p.goto(base+'one/')
    p.click('#nav-files')
    p.fill('#title','First')
    p.click('#save')
    p.wait_for_function("location.search.includes('id=')")
    first=p.url
    p.goto(base+'one/')
    p.click('#nav-files')
    p.fill('#title','Second')
    p.click('#nav-templates')
    p.click('#builtin')
    p.click('[data-template="poster"]')
    p.wait_for_function("location.search.includes('id=')")
    second=p.url
    browser.close()
    browser=launch()
    p=browser.new_page()
    for url,title in [(first,'First'),(second,'Second')]:
        p.goto(url)
        p.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
        assert p.input_value('#title')==title
    p.goto(base)
    p.wait_for_selector("#cards canvas")
    p.evaluate("""async()=>{
        const [a,b]=await Library.run('projects','getAll');
        a.files.audio=new File(['bad'],'invalid.wav',{type:'audio/wav'});
        b.cut={start:0,end:1};
        await Library.enqueue(a,['16:9'],24);
        await new Promise(resolve=>setTimeout(resolve,20));
        await Library.enqueue(b,['16:9'],24);
    }""")
    p.goto(base+'#queue')
    p.wait_for_selector('#resource-drawer[open]')
    p.reload()
    p.wait_for_selector('#resource-drawer[open]')
    panel=p.query_selector('#resources').content_frame()
    panel.click('#run')
    panel.wait_for_selector('#jobs .primary')
    assert '失败' in panel.inner_text('#jobs')
    assert '已完成' in panel.inner_text('#jobs')
    browser.close()
    print('passed')
