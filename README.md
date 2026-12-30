# MELLOW 音乐视频工作台

在浏览器中导入本地音乐（含网易云音乐 `.ncm` 本地解密）、封面和 LRC 歌词，预览带有波形和歌词的音乐视频，并导出 MP4。

**背景构图**　选择「动态壁纸」后，在栏目名称下展开「背景构图」。其他模板从「专业创作 → 背景」进入。展开时可在预览区拖动、滚轮缩放，双击重置当前画幅。选择「完整显示」可设置留白底色，选择「模糊填充」可单独调节边缘模糊。动态壁纸和普通背景各自按画幅保存，普通背景的纯色模式无需构图。

[查看 Web 版开发记录表](ROADMAP.md) · [使用 CLI、MCP 与 Codex Skill 制作视频](AGENT-GUIDE.md)

## 本地运行

安装 Python 3.10+ 后，Windows 双击 `MELLOW.cmd`，或在项目目录运行 `python launch.py`。保持终端打开，在 Chrome 或 Edge 中[打开工作台](http://127.0.0.1:53033/)。页面自带一套原创演示素材，也可以直接导入你自己的文件。

- 支持 16:9、9:16、4:3 和 3:4，导出前可以在弹窗中选择画面比例和 24、30 或 60 FPS。
- 同一时间戳下的两句歌词可显示为原文和译文。逐字高亮优先使用 Enhanced LRC 的逐字时间戳，普通 LRC 则根据每句时长估算。
- MP4 使用 H.264 视频和 AAC 音频，编码在浏览器中完成。
- 支持在首页和编辑器「替换音频」中导入 `.ncm`，由本机 Python 服务解密为原始音频，不要求另装 ncmdump 或 FFmpeg。

## 从一首歌开始

1. 打开即进入工作台。新建时可以先在右侧选择模板、风格和预览画幅，再拖入歌曲、同名 LRC 与图片。左侧「音乐」管理本地目录，「项目」打开或备份工程，「队列」查看批量导出。只有音频时，优先提取内嵌封面，没有时自动生成。可编辑歌名和歌手。
2. 在「智能歌词」粘贴网易云单曲链接、App 分享文案或歌曲 ID，可提取原文并按时间戳合并译文。也可在「歌词校准」修改原文、翻译和时间。播放时点击「打点」记录该句时间。逐字时间使用 `<00:01.200>字` 格式，直接编辑标记即可。
3. 选择「智能选段」自动截取高能片段，或手填起止秒数。按空格播放，按 Ctrl+S 保存。在 04 模板选择「多图卡点」可一次导入 2 至 20 张图。
4. 点击「导出视频」直接生成 MP4。点击「发布素材」可下载当前帧的 PNG 和复制文案。
5. 多首歌可在项目库中勾选，点击「批量成片」，设定模板、画幅、帧率和片段，再启动队列。请保持页面打开，每个任务单独下载。
6. 项目、队列和成片使用当前站点的 IndexedDB。不同浏览器、端口和电脑不共享数据。项目库中的「备份」可下载含素材的 .mellow 文件，拖回首页即可作为新工程导入。清理站点数据前请备份并下载成片。删除项目不会删除已提交的队列快照，需另行移除队列任务。

## 检查 Windows 启动环境

双击 `MELLOW.cmd` 打开网页。可以先在终端执行 `MELLOW.cmd --check`，只检查 Python 和网页文件。`MELLOW.cmd --no-browser` 会在当前窗口启动独立服务，随后可在浏览器打开 [MELLOW](http://127.0.0.1:53033/)。关闭服务用 Ctrl+C。网页不需要启动 OPC。命令行与 MCP 另需 `.venv-agent` 和 `requirements-agent.txt` 中的依赖。设置 `MELLOW_PYTHON` 可指定 Python 可执行文件。未指定时依次检查项目虚拟环境、`OPC_STUDIO_PYTHON`、本机 Codex 附带的 Python、Windows Python 启动器和系统 Python。仅含普通音频支持的安装也可直接使用 WAV、MP3 等文件。

## 处理导出中断

回到「队列」即可看到中断的任务。已完成的成片可以直接下载。看到「已中断」时点击该行的「重试」。工程指定的选段超出素材时长时，只将对应项标记为失败。请回到工程调整选段，重新加入队列。多个同源窗口共享任务状态，取消任务后旧窗口不能把它改回完成。下载前请勿清理站点数据。

使用 CLI 或 MCP 同时导出视频和工程时，请为两个文件预留空间。任一文件保存失败时会尝试撤销本次写入，已有同名文件会保留。取消后台批量任务后，在当前 MCP 会话用 `mellow_status` 查看 `result.results` 中已完成文件和错误，`remaining` 表示尚未完成的条数。

安装项目依赖和 Playwright 浏览器后，可在项目目录分别运行 `python tests/test_export_reliability.py`、`python tests/queue_recovery.py` 和 `python tests/export_roundtrip.py`。可将 `MELLOW_BROWSER` 设为 `msedge`。测试使用独立浏览器数据和临时静音文件。

## 自有素材目录

编辑器「匹配歌词和封面」可以读取自有 HTTPS JSON 目录。可先点「填入示例地址」再点「读取目录」。格式见 [示例](media/catalog.json)，每项含 title、artist、album、duration（秒），以及 lrc 字符串或 cover 图片路径。图片应与目录同源，支持 JPEG、PNG 和 WebP。跨域服务需允许浏览器读取资源。只使用已有授权的素材，目录不提供歌曲下载。初次读取需要手动操作，勾选导入时自动查询后会在本地匹配失败时请求该目录。

## NCM 导入

- 首页可拖入或选择 `.ncm`，编辑器「替换音频」也支持 `.ncm`。请在 Chrome 或 Edge 中通过 `MELLOW.cmd` 或 `python launch.py` 启动后使用；普通静态服务器没有本地解密接口。
- NCM 文件只发送到本机 `127.0.0.1` 的 Python 服务，由内置的纯标准库解密模块处理，不联网，也不要求另装 ncmdump、FFmpeg 或其他 Python 包。解密不重新编码，保留原始音频流。
- 导入时优先使用 NCM 内的歌名、歌手、专辑和封面；缺失时再读取音频标签、同名图片，或自动生成封面。支持经典 `CTENFDAM` 容器，单个文件不超过 512 MB。损坏文件或不支持的新变体会显示错误。
- CLI 与 MCP 同样支持 NCM 音频导入：`search` 会把头信息有效且不超过 512 MB 的经典 NCM 标为 `supported`，`mellow_import` 或 `.\MELLOW.cmd import "歌曲.ncm"` 可直接导入并返回可复用的 job，`preview` / `create` 的 `audio` 或匹配到的 `song` 会先在本机临时解密为原始格式音频，再连同 NCM 元数据、内嵌封面和同名 LRC 一起渲染。NCM 原文件不会被修改或改写；临时解码文件在任务结束后清理，`--save-project` 则把可直接播放的音频保存进工程。
- 仅用于转换你合法获得的本地文件。本功能不连接平台账号，也不绕过付费、会员或权限校验。

## 网易云链接取词

- 打开编辑器左侧的「智能歌词」，粘贴网易云单曲链接、App 分享文案或歌曲 ID，点击「提取歌词」。支持 `music.163.com`、`y.music.163.com` 单曲链接和 `163cn.tv` 分享短链；暂不支持歌单、专辑或其他音乐平台链接。
- 该流程对照 [LrcHelper](https://github.com/ludoux/LrcHelper) 的取词方式在本机 Python 中重建，不需要 `.NET`、`163lrc.exe` 或打开额外窗口。原文来自 `song/media`，译文来自 `song/lyric`，在浏览器中按时间戳合并；有译文时自动显示第二行。
- 取词只读取歌词和歌曲信息，不下载音频。本机服务需要能访问 `music.163.com`；提取失败会保留当前歌词。若某些歌词被登录状态限制，可在启动前设置环境变量 `MELLOW_NETEASE_COOKIE` 为你的网易云 Cookie，它只由本机 Python 读取，不写入工程。
- 歌词来自第三方服务，可用性和准确性以网易云音乐为准。仅用于你有权使用的歌词，不支持歌单/专辑批量下载。
- 没有匹配的时间轴歌词时，可从链接提取、导入 LRC，或手动编辑；本版没有人声转写。

## 自动化检查

在已安装 Playwright、Chrome、Edge、FFmpeg 和 ffprobe 的测试环境中启动工作台，再运行以下命令。PowerShell 下可用 `$env:BROWSER='msedge'` 选择 Edge。完整歌曲测试需要自己提供可用音频和同名 LRC。浏览器测试默认连接 `http://127.0.0.1:53033/`，也可用 `MELLOW_URL` 指向其他测试地址。

```text
python tests/ncmdump.py
python tests/ncm_import.py
python tests/lyrics_link.py
python tests/smoke.py
python tests/recovery.py
python tests/montage.py
python tests/ncm.py
python tests/lyrics_link_ui.py
python tests/song.py "Artist - Song.mp3" "Artist - Song.lrc"
```

`tests/ncmdump.py` 不启动服务器，使用合成的 NCM 容器检查 AES、密钥流和不同封面布局。`tests/ncm_import.py` 检查共享 CLI/MCP 的 NCM 搜索识别、`mellow_import` 导入、临时解密、同名 LRC/内嵌封面和错误文件分支。`tests/ncm.py` 会用 FFmpeg 生成短音频并封装成 NCM，验证首页导入、刷新恢复和编辑器替换，不依赖受版权保护的样本。`tests/lyrics_link.py` 用模拟响应检查链接解析、取词、缓存和错误分支；`tests/lyrics_link_ui.py` 模拟本机歌词接口，验证弹窗取词、译文合并和失败时保留原歌词，不访问外部网络。

视频使用浏览器 WebCodecs 和 Mediabunny 1.66.8 编码。高分辨率长片和多项目队列需要足够的内存与站点存储空间。浏览器重启后，未完成的任务可以从头开始。工作台不内置平台账号登录，生成的文案与封面供手动发布。

## 智能歌词 · RC2

- 请使用 MELLOW.cmd 或 python launch.py 启动。普通静态服务器不提供本机目录、歌词链接和翻译接口。
- 首页导入会优先使用所选 LRC，随后查询本机 media/projects 下的工程、当前浏览器的历史工程以及主动启用的授权目录。按歌名、歌手及可用时长筛选。已有原文时，只为原文和时间对得上的句子补充译文。
- 左侧「智能歌词」可重新匹配或补译中文。翻译需要在启动前配置环境变量 DEEPSEEK_API_KEY，重启本机服务后生效。密钥由本机 Python 进程读取，不写入工程。可通过 MELLOW_TRANSLATION_MODEL 覆盖默认模型 deepseek-flash。
- 自动翻译默认关闭。开启并确认后，本标签页后续导入的外语歌词会按每批最多 40 句发给 DeepSeek，可能按量计费。语言按文字特征估计，混合语言可能误判，可手动补译。重开旧工程只自动复用已有译文。
- 在「歌词校准」中点击单行「译」可以重新翻译这一句。应用后会保存到工程。点击「下载 LRC」可保存双语歌词文件。
- 没有匹配的时间轴歌词时，可从网易云链接提取、导入 LRC 或手动编辑。本版没有人声转写或商业歌词检索服务。
- python -B tests/service.py 和 python -B tests/lyrics.py 分别测试翻译适配器和浏览器交互。测试使用模拟响应，不调用付费翻译。
