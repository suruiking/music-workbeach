"""Exercise studio backup on an isolated origin and temporary storage."""
from pathlib import Path
import sys
import tempfile
import threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import launch
import project_store

with tempfile.TemporaryDirectory() as tmp, launch.LocalServer(('127.0.0.1',0),launch.Handler) as http:
    project_store.SYNC = Path(tmp)
    launch.URL = 'http://127.0.0.1:%d/' % http.server_port
    threading.Thread(target=http.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge',headless=True)
        page = browser.new_page()
        page.goto(launch.URL+'one/?new=1#settings')
        f = page.frame_locator('iframe[src*="panel=1"]')
        toggle = f.locator('#agent-backup')
        toggle.wait_for(timeout=8000)
        assert toggle.is_checked()
        page.evaluate("""async()=>{
          const audio=new File([await (await fetch('/media/demo.wav')).blob()],'demo.wav',{type:'audio/wav'});
          await Library.run('projects','put',{id:Library.id(),name:'initial',updated:1,lyrics:[],
            settings:{template:'classic',title:'demo'},files:{audio}});
          await Library.waitForBackup();
        }""")
        assert len(list(Path(tmp).glob('*.mellow')))==1
        toggle.uncheck()
        page.reload()
        toggle.wait_for(timeout=8000)
        assert not toggle.is_checked()
        page.evaluate("""async()=>{
          const [p]=await Library.run('projects','getAll');
          await Library.run('projects','put',{...p,name:'offline',updated:2});
          await Library.waitForBackup();
        }""")
        assert project_store.projects('offline')['total']==0
        page.evaluate("localStorage.removeItem('mellowBackup')")
        with page.expect_response('**/api/agent/backup') as response:
            page.reload()
        assert response.value.ok and project_store.projects('offline')['total']==1
        toggle.uncheck()
        with page.expect_response('**/api/agent/backup') as response:
            toggle.check()
        assert response.value.ok
        assert project_store.projects('offline')['total']==1
        with page.expect_response('**/api/agent/backup') as response:
            page.evaluate("""async()=>{
              const [p]=await Library.run('projects','getAll');
              await Library.run('projects','put',{...p,name:'updated',updated:3});
            }""")
        assert response.value.ok
        assert project_store.projects('updated')['total']==1
        toggle.uncheck()
        assert page.request.post(launch.URL+'api/agent/backup',data='bad').status==403
        browser.close()
    http.shutdown()
    print('Studio backup: automatic sync, opt-out, recovery, update, origin check OK')
