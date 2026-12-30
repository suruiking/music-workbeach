"""Offline two-tab queue tests using a controlled renderer, with no media requests."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:53033"
HOST = """<script>localStorage.mellowBackup='off'</script><iframe id="panel" width="1100" height="800"
  src="/?panel=1#closed" onload="this.contentWindow.MellowPanels.navigate('queue')"></iframe>"""
ENGINE = """<script>
window.MellowEngine={
  render(project,progress) {
    parent.renders=(parent.renders||0)+1;
    progress('测试编码');
    return new Promise(resolve=>{parent.finish=()=>resolve(new Blob(['synthetic']))});
  },
  cancel() {parent.stops=(parent.stops||0)+1;parent.finish()}
}
</script>"""


def respond(route):
    path = urlsplit(route.request.url).path
    if not route.request.url.startswith(ORIGIN + "/"):
        return route.abort()
    if path == "/host":
        return route.fulfill(body=HOST, content_type="text/html")
    if path == "/one/":
        return route.fulfill(body=ENGINE, content_type="text/html")
    if path in ("/", "/home.js", "/home.css", "/one/library.js"):
        return route.fulfill(path=ROOT / (path.lstrip("/") or "index.html"),
                             content_type="text/html" if path == "/" else
                             "text/css" if path.endswith(".css") else "application/javascript")
    return route.fulfill(body="window.showLocalMusic=()=>{}", content_type="application/javascript")


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv("MELLOW_BROWSER") or None, headless=True)
        context = browser.new_context(service_workers="block")
        context.route("**/*", respond)
        errors = []
        def tab():
            page = context.new_page()
            page.set_default_timeout(5500)
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(ORIGIN + "/host")
            panel = page.query_selector("#panel").content_frame()
            panel.wait_for_selector("#queue")
            return page, panel

        try:
            page, first = tab()
            first.evaluate("""async()=>{
              const put=(id,status)=>Library.run('jobs','put',{id,name:id+'.mp4',status,created:Date.now(),project:{}});
              await put('old','编码中');
              await put('legacy','等待中');
              await Library.run('outputs','put',{id:'legacy',blob:new Blob(['saved'])});
              await put('active','等待中');
              MellowPanels.navigate('queue');
            }""")
            expect(first.locator("#job-old")).to_contain_text("已中断")
            expect(first.locator("#job-legacy")).to_contain_text("已完成")
            first.click("#run")
            first.wait_for_function("window.renders===1")
            _, second = tab()
            expect(second.locator("#job-active")).to_contain_text("编码中")
            assert first.evaluate("window.renders") == 1
            second.locator("#jobs .row").filter(has_text="active.mp4").get_by_text("取消").click()
            expect(first.locator("#job-active")).to_contain_text("已取消")
            first.wait_for_function("!MellowPanels.busy()")
            assert first.evaluate("window.stops") == 1
            assert not first.evaluate("Library.run('outputs','get','active')")
            second.locator("#jobs .row").filter(has_text="active.mp4").get_by_role("button", name="重试").click()
            second.wait_for_function("window.renders===1")
            second.evaluate("finish()")
            expect(first.locator("#job-active")).to_contain_text("已完成")
            second.wait_for_function("!MellowPanels.busy()")
            first.evaluate("Library.run('outputs','delete','active')")
            first.locator("#jobs .row").filter(has_text="active.mp4").get_by_text("下载 MP4").click()
            expect(second.locator("#job-active")).to_contain_text("已中断")
            first.locator("#jobs .row").filter(has_text="active.mp4").get_by_role("button", name="重试").click()
            first.wait_for_function("window.renders===2")
            page.close()
            second.evaluate("MellowPanels.navigate('queue')")
            expect(second.locator("#job-active")).to_contain_text("已中断")
            second.locator("#jobs .row").filter(has_text="active.mp4").get_by_text("移除").click()
            expect(second.locator("#job-active")).to_have_count(0)
            assert awaitable_checks(second)
            assert not errors, errors
            print("queue passed: interrupted tabs, legacy output, cancel, retry, lost cache, rollback, stale writer")
        finally:
            browser.close()


def awaitable_checks(panel):
    return panel.evaluate("""async()=>{
      const {run,changeJob}=Library;
      const id='unit',blob=new Blob(['ok']);
      await run('jobs','put',{id,status:'等待中'});
      const first=await changeJob(id,'claim');
      if(!first || await changeJob(id,'claim'))return false;
      await changeJob(id,'cancel',{revision:first.revision});
      await changeJob(id,'retry');
      const next=await changeJob(id,'claim');
      if(await changeJob(id,'complete',{revision:first.revision,blob}))return false;
      const original=IDBObjectStore.prototype.put;
      let aborted=false;
      IDBObjectStore.prototype.put=function(row){
        const req=original.call(this,row);
        if(this.name==='outputs')req.onsuccess=()=>this.transaction.abort();
        return req;
      };
      try{await changeJob(id,'complete',{revision:next.revision,blob})}
      catch{aborted=true}finally{IDBObjectStore.prototype.put=original}
      if(!aborted || (await run('jobs','get',id)).status!=='编码中' || await run('outputs','get',id))return false;
      const done=await changeJob(id,'complete',{revision:next.revision,blob});
      if(await changeJob(id,'remove',{revision:first.revision}))return false;
      await changeJob(id,'remove',{revision:done.revision});
      return !await run('jobs','get',id) && !await run('outputs','get',id)
        && !await changeJob(id,'complete',{revision:next.revision,blob});
    }""")


if __name__ == "__main__":
    run()
