"""Optional full-length acceptance test with a local audio file and paired LRC."""
from playwright.sync_api import sync_playwright
import os,sys,time,subprocess,json,math
from pathlib import Path
root=os.getenv('MELLOW_URL','http://127.0.0.1:53033/')
with sync_playwright() as pw:
    b=pw.chromium.launch(channel=os.getenv('BROWSER','chrome'),headless=True)
    page=b.new_page()
    page.on('pageerror',lambda e:print(e,flush=True))
    page.goto(root)
    page.click('[data-template=poster]')
    start=time.monotonic()
    page.set_input_files('#desk-import',sys.argv[1:])
    page.wait_for_url('**/one/?id=*')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
    print(b.version,page.input_value('#title'),page.input_value('#artist'),page.inner_text('#cover-name'),page.inner_text('#lyric-details'),flush=True)
    page.click('#pro')
    page.click('#clip')
    page.click('[data-length="30"]')
    print('highlight',page.input_value('#from'),page.input_value('#to'),flush=True)
    page.click('#cut [data-close]')
    page.click('#save')
    page.wait_for_function("document.querySelector('#saved').textContent.includes('已保存')")
    page.reload()
    page.wait_for_function("document.querySelector('#saved').textContent.includes('恢复')")
    duration=page.eval_on_selector('#audio','a=>a.duration')
    page.click('#export')
    with page.expect_download(timeout=600000) as dl:
        page.click('#export-start')
    path=dl.value.path()
    data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)]))
    video=next(s for s in data['streams'] if s['codec_name']=='h264')
    audio=next(s for s in data['streams'] if s['codec_name']=='aac')
    print('total seconds',round(time.monotonic()-start,2),'frames',video['nb_frames'],'video',video['duration'],'audio',audio['duration'],'source',duration,flush=True)
    assert abs(float(video['duration'])-float(audio['duration']))<.08
    assert abs(int(video['nb_frames'])-math.ceil(duration*30))<3
    times=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v','-show_entries','packet=pts_time','-of','json',str(path)]))
    ts=sorted(float(p['pts_time']) for p in times['packets'])
    assert max(b-a for a,b in zip(ts,ts[1:]))<.035
    print('passed')
