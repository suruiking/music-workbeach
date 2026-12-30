"""End-to-end WebCodecs test with 2 seconds of generated silence and no external assets."""
import asyncio
import os
from urllib.parse import urlsplit
import sys
import tempfile
import wave
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.modules["ncmdump"] = None  # Exercises the ordinary-audio installation.
import mellow_agent as agent
import mellow_mcp as mcp
import project_store


async def check_queue(project):
    async def route(request):
        path = urlsplit(request.request.url).path
        if path == "/host":
            return await request.fulfill(content_type="text/html", body="""<script>localStorage.mellowBackup='off'</script>
              <iframe id="q" src="/?panel=1" onload="this.contentWindow.MellowPanels.navigate('queue')"></iframe>""")
        if path in ("/", "/home.css", "/home.js"):
            return await request.fulfill(path=agent.ROOT / (path[1:] or "index.html"))
        if path == "/one/local-music.js":
            return await request.fulfill(content_type="application/javascript", body="window.showLocalMusic=()=>{}")
        if path.startswith("/media/") or path.startswith("/one/demo"):
            return await request.abort()
        await agent.offline(request)

    async with agent.async_playwright() as pw:
        browser = await pw.chromium.launch(channel=os.getenv("MELLOW_BROWSER") or None, headless=True)
        try:
            page = await browser.new_page(service_workers="block")
            await page.route("**/*", route)
            await page.goto(agent.ORIGIN + "/host")
            panel = await (await page.query_selector("#q")).content_frame()
            await panel.evaluate("""()=>{
              const file=document.createElement('input');file.type='file';file.id='projectFile';document.body.append(file)
            }""")
            await panel.set_input_files("#projectFile", project)
            await panel.evaluate("""async()=>{
              const p=await Library.unpack(projectFile.files[0]);
              await Library.enqueue({...p,name:'invalid',cut:{start:0,end:100}},['9:16'],24);
              await Library.enqueue({...p,name:'valid'},['9:16'],24);
              MellowPanels.navigate('queue');
            }""")
            await panel.click("#run")
            await panel.wait_for_function("""()=>{
              const labels=[...document.querySelectorAll('#jobs .row small')];
              return labels.length===2 && !MellowPanels.busy() &&
                labels.every(l=>/已完成|失败/.test(l.textContent));
            }""",timeout=60000)
            result = await panel.evaluate("""async()=>{
              const rows=await Library.run('jobs','getAll'),blobs=await Library.run('outputs','getAll');
              return [rows.find(j=>j.name.startsWith('invalid_')).error,rows.find(j=>j.name.startsWith('valid_')).status,
                blobs.length,await blobs[0]?.blob.slice(4,8).text()];
            }""")
            assert result == ["选段超出音频时长", "已完成", 1, "ftyp"], result
            print("queue skipped out-of-range cut and rendered the next video", flush=True)
        finally:
            await browser.close()


async def check(folder):
    audio = folder / "silence.wav"
    with wave.open(str(audio), "wb") as wav:
        wav.setparams((1, 2, 44100, 0, "NONE", ""))
        wav.writeframes(bytes(2 * 2 * 44100))
    video = folder / "sample.mp4"
    project = video.with_suffix(".mellow")
    preview = folder / "preview.png"
    job = agent.Job(audio=str(audio), start=0, end=1, ratio="9:16", fps=24, title="静音测试",
                    output=str(video), save_project=True)
    first = await agent.run_job(job)
    assert first["bytes"] == video.stat().st_size and video.read_bytes()[4:8] == b"ftyp"
    manifest, assets = project_store.manifest(project)
    assert manifest["settings"]["aspect-ratio"] == "9:16" and assets["audio"] == audio.stat().st_size
    await agent.run_job(agent.Job(project=str(project), output=str(preview)), preview=True)
    assert preview.read_bytes().startswith(b"\x89PNG")
    print("offline MP4, project and preview roundtrip passed", first["bytes"], flush=True)

    await check_queue(project)
    second = folder / "second.mp4"
    # One item fails without overwriting, one completes, then stop the last item.
    last = job.model_copy(update={"output": str(folder / "cancelled.mp4")})
    items = [job, job.model_copy(update={"output": str(second)}), last]
    reached = asyncio.Event()
    render = agent.run_job
    async def observe(item, **kwargs):
        if item is last:
            reached.set()
            await asyncio.Event().wait()
        return await render(item, **kwargs)
    with patch.object(agent, "run_job", observe):
        key = (await mcp.mellow_batch(items))["id"]
        await asyncio.wait_for(reached.wait(), 90)
        status = await mcp.mellow_cancel(key)
    assert status["status"] == "cancelled"
    assert status["result"]["failed"] == 1 and status["result"]["remaining"] == 1
    assert status["result"]["results"][1]["output"] == str(second) and second.is_file()
    assert not Path(last.output).exists() and not list(folder.glob(".mellow-*"))
    assert mcp.mellow_status(key) == status
    print("cancelled batch retained completed paths and per-item errors")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        asyncio.run(check(Path(root)))
