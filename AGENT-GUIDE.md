# 用 Agent 制作音乐视频

在装好 MCP 和 Skill 的 Codex 新会话中，可以直接说

> $mellow 用示例曲做一条 15 秒的竖屏黑胶视频，配一张原创的夏夜海岸封面。先看预览，确认双语歌词可读后导出 MP4，也给我一份工程。

绘图由 Agent 的图像工具完成。工作台读取本地封面，复用网页的渲染器。没有生图工具时可以指定现成图片。无需开启网页服务。任务使用独立的浏览器环境，无法读取当前标签页未保存的编辑。要继续手工编辑，请在创作台导入生成的 `.mellow` 文件。该文件包含音频等素材。

## 后台查歌和工程

用 mellow_search 或 `.\MELLOW.cmd search Drown` 查询曲库。supported 表示可直接交给 preview/create。头信息有效且不超过 512 MB 的经典 NCM 会标记为 supported，传入 audio 或按 song 匹配后由 MCP/CLI 在本机临时解密，并沿用 NCM 歌名、歌手、专辑、内嵌封面和同名 LRC；损坏或不支持的新变体仍为 false，只列文件信息和关联素材。timed_lines 只统计含正文的 LRC 时间行。cover_path 指独立封面，内嵌图需在预览时核实。

用 mellow_projects 或 `.\MELLOW.cmd projects Drown` 查询 exports/agent-library、exports 和用户 Downloads 下的 .mellow。可用 --folder 指定单个目录，或通过 MELLOW_PROJECTS 环境变量追加目录（Windows 用分号分隔）。把结果中的 project 路径交给 preview 或 create。skipped 表示无法读取的工程数。

刷新本机工作台后，「Agent 本机备份」默认开启，保留已手动关闭的设置。启动时补同步未备份的工程，导入和保存后更新 exports/agent-library 中的同 ID 工程及素材。单工程上限 512 MB。失败时可在设置中重新备份。删除项目或关闭开关不会删除磁盘副本。

## 网易云歌曲搜索

调用 `mellow_netease_search(title="Go Easy", artist="Dua Lipa", local_lrc="本机 LRC 绝对路径")`。可选 album 和实际 duration（秒）。本地歌词只用于本机比对。最多核对前三个精确候选，原文和时间戳逐行相同且每行均有中文时返回 matched_bilingual_lrc。该 ID 适合配词，不能据此确定下载件的发行版本。无本地歌词时，唯一精确匹配可返回 metadata。遇到 unresolved 应检查候选或索取链接。

把返回的 songId 传给 `mellow_extract_lyrics(link=歌曲ID)`，将 lyrics_path 交给预览任务的 lyrics。原文件不会被覆盖。

## 导演模式

在 Codex 中说“用 $mellow 给示例曲选一个适合海边黄昏的模板，做 15 秒竖屏视频，给我看对比图”。Agent 会分析动态、对比预览、选版、导出并检查成片。风格判断来自 Agent。直接运行 create 仍只渲染传入的配置。

本地分析脚本依赖 ffmpeg 和 ffprobe。可直接运行以下命令。

```powershell
$D = ".agents/skills/mellow/scripts/director.py"
python -B $D analyze media/demo.wav
python -B $D prefs
python -B $D check exports/Summer-Echo.mp4 --seconds 15
```

说“以后默认用竖屏”可保存偏好，说“清除默认比例”可移除。偏好保存在用户主目录的 .mellow/director.json，只用于 Skill 的新作品。质检会提示疑似黑帧、冻结、静音与音视频流时间偏差，歌词口型和逐字节奏仍需要试听核对。

## 初次安装或换电脑

在项目根目录运行以下 PowerShell 命令。使用 Python 3.11 或更高版本和本机 Chrome 或 Edge。已注册的机器无需重复执行。

```powershell
python -m venv .venv-agent
$python = (Resolve-Path .venv-agent\Scripts\python.exe).Path
& $python -m pip install -r requirements-agent.txt
$script = (Resolve-Path mellow.py).Path
codex mcp add mellow -- $python -B -X utf8 $script mcp
codex mcp get mellow
```

项目内 Skill 位于 [SKILL.md](.agents/skills/mellow/SKILL.md)。需要在任意目录使用时，将整个 mellow 文件夹复制到用户目录下的 `.agents/skills/`，然后新建会话。移动项目后先用 `codex mcp remove mellow` 删除旧注册，再按新路径注册。其他 MCP 客户端选择 stdio，command 填上述 Python 绝对路径，args 依次填 `-B`、`-X`、`utf8`、mellow.py 绝对路径、`mcp`。仅向信任的本机客户端提供此服务，它能访问当前用户有权限读取的本地媒体并创建文件。

## CLI

双击 MELLOW.cmd 仍会打开工作台。有参数时运行以下命令，进度在 stderr，结果在 stdout，以 UTF-8 JSON 返回。

```powershell
.\MELLOW.cmd search --folder "D:\CloudMusic"
.\MELLOW.cmd import "D:\CloudMusic\歌曲.ncm"
.\MELLOW.cmd preview --demo --template vinyl --look dream --ratio 9:16 --clip 15 --at 3 --save-project
.\MELLOW.cmd create --demo --start 8 --end 12 --fps 30 --save-project
.\MELLOW.cmd create --help
.\MELLOW.cmd options
```

将 preview 返回的 project 路径传给 `create --project "工程路径.mellow"` 可复用预览选段和设置。来源从 --audio、--song、--demo、--project 中选择一个。--song 支持指定 --folder。可用 --cover、--background 和 --lyrics 提供本机素材。默认匹配同名 LRC、同名图片或内嵌封面。--audio 也接受 `.ncm`：MCP/CLI 会先在本机临时解密，再使用 NCM 内的歌名、歌手、专辑和封面；原文件不变，任务结束后清理临时音频。其他音频使用可直接播放的本地文件，实际解码能力取决于浏览器。--translation 只控制已有译文的显示。渲染不联网下载或付费翻译。

`.\MELLOW.cmd import "歌曲.ncm"` 只做本机导入并返回可复用 job，不启动浏览器；如果 Agent 或 MCP 客户端拒绝调用解密类工具，可以直接运行这个命令完成导入，再把返回的 `job` 交给 preview/create。

选段使用 --start 和 --end（秒）或 --clip（full、15、30、60、chorus）。--at 相对选段开头计时。自动选段是估计值，建议先预览。默认写入项目的 exports 目录，指定 --output 时请提供新的 .png 或 .mp4 路径。--save-project 另存同名工程，已有文件不会被覆盖。

批处理用 `.\MELLOW.cmd batch jobs.json`。清单为 UTF-8 JSON 数组，路径相对启动目录。参数校验失败会拒绝整份清单，渲染阶段的单项失败会记录在 results 中并继续执行，若有失败退出码为 1。

```json
[
  {"demo":true,"template":"poster","ratio":"9:16","clip":"15"},
  {"demo":true,"template":"classic","ratio":"16:9","start":8,"end":12}
]
```

## MCP 工具

| 工具 | 用法 |
| --- | --- |
| mellow_search | query、folder 和 limit 均可选 |
| mellow_import | 传 audio 本地路径，支持 MP3、FLAC、WAV、M4A、AAC、OGG、OPUS 和经典 NCM（NCM 在本机解密）。返回元数据、歌词状态、封面和可直接复用的 job。import_id 标识文件版本，预览和导出传 job，保留原文件。 |
| mellow_options | 返回 Job 参数定义 |
| mellow_preview | 传 job 对象，返回 PNG 路径和素材信息 |
| mellow_create_video | 传 job，默认返回后台任务 id |
| mellow_batch | 传 items 数组，按顺序渲染 |
| mellow_status | 传 id，查询进度、结果和错误 |
| mellow_cancel | 传 id，取消任务并保留已完成文件 |

MCP 传绝对路径。create_video 与 batch 在外层传 background 为 false 可等待完成，job 内的 background 是背景图片路径。`mellow_search` 标记为 supported 的 `.ncm` 可直接交给 `mellow_import`，也可直接用搜索返回的标题/文件名作为 song 匹配；`mellow_import` 会先在本机解密并返回可复用 job，直接给 `preview` / `create` 传 `.ncm` 也会解密。默认后台任务只在同一服务进程内有效，关闭连接前请等待 done、partial、failed 或 cancelled。最多 16 个在途后台任务，保留最近 100 条状态。不同进程不共享队列。

## 验证

安装 ffprobe 后，在根目录运行 `.\.venv-agent\Scripts\python.exe -B -X utf8 tests/agent.py`。测试用临时目录和自带示例验证 CLI、MCP、NCM 音频导入、选段回读、导出编码、取消和批量容错；不依赖浏览器的 NCM 导入检查可运行 `tests/ncm_import.py`。
