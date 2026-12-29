# 用 Agent 制作音乐视频

在装好 MCP 和 Skill 的 Codex 新会话中，可以直接说

> $mellow 用示例曲做一条 15 秒的竖屏黑胶视频，配一张原创的夏夜海岸封面。先看预览，确认双语歌词可读后导出 MP4，也给我一份工程。

绘图由 Agent 的图像工具完成。工作台读取本地封面，复用网页的渲染器。没有生图工具时可以指定现成图片。无需开启网页服务。任务使用独立的浏览器环境，无法读取当前标签页未保存的编辑。要继续手工编辑，请在创作台导入生成的 `.mellow` 文件。该文件包含音频等素材。

## 后台查歌和工程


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
.\MELLOW.cmd preview --demo --template vinyl --look dream --ratio 9:16 --clip 15 --at 3 --save-project
.\MELLOW.cmd create --demo --start 8 --end 12 --fps 30 --save-project
.\MELLOW.cmd create --help
.\MELLOW.cmd options
```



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
| mellow_import | 检查可播放音频及关联歌词，返回可用于预览的 job |
| mellow_projects | 查询本机工程备份 |
| mellow_netease_search | 按歌名、歌手和可选的本地歌词匹配单曲 |
| mellow_extract_lyrics | 按单曲链接或 ID 获取时间轴歌词 |
| mellow_options | 返回 Job 参数定义 |
| mellow_preview | 传 job 对象，返回 PNG 路径和素材信息 |
| mellow_create_video | 传 job，默认返回后台任务 id |
| mellow_batch | 传 items 数组，按顺序渲染 |
| mellow_status | 传 id，查询进度、结果和错误 |
| mellow_cancel | 传 id，取消任务并保留已完成文件 |


## 验证
