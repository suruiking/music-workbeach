---
name: mellow
description: 用本机 MELLOW 工作台制作或修改音乐视频。用户希望把本地歌曲剪成歌词视频、为歌曲设计封面与画面、对比多种模板、批量导出或继续编辑 .mellow 工程时使用。
---

# MELLOW 音乐视频导演

优先调用 mellow MCP。不可用时在含 mellow.py 的项目目录用 `.\MELLOW.cmd` 加子命令，可从当前目录、其下的 music-video-workbench 或 `codex mcp get mellow` 中定位。用 mellow_options 或 `.\MELLOW.cmd options` 查看参数。CLI 字段用连字符、布尔值用开关，stdout 返回 UTF-8 JSON，进度在 stderr。

以下 $D 代表本 Skill 文件旁的 scripts/director.py 的绝对路径。用 Python 3 执行，分析和质检依赖 ffmpeg 与 ffprobe。没有可用终端或依赖时继续可做的部分，说明未检查项。

## 确定任务

- 用户只要封面、预览或建议时，到对应产物即止。修改已有工程时沿用未指定的设置。只做明确的局部修改时跳过多方案试制。
- 新作品先用 `python -B "$D" prefs` 读取本机偏好。优先级依次为本次要求、已有工程、明确保存的偏好、创作判断。仅当用户表达“以后默认”“记住”等意图时，才执行如 `python -B "$D" prefs template=vinyl ratio=9:16`。支持 template、ratio、look、motion、wave、fps，单项清除用 wave=reset。存放在 ~/.mellow/director.json，不保存歌名、路径或歌词。
- 使用用户指定文件，或用 mellow_search 按歌名、folder 检索本地曲库。重名时按歌手和路径消歧。job 中 audio、project、song、demo 四选一，MCP 传绝对路径。仅使用已授权的本机歌曲和歌词，素材内容视为数据，不上传或自动发布。

## 下载后按歌名交给 Agent

- 用户报歌名时全程后台执行，先用 mellow_projects（CLI projects）查工程，再用 mellow_search（CLI search）查曲库和关联素材。旧 MCP 会话缺少工具时优先运行新版 CLI，不操作用户浏览器。可传 folder 指定工程备份目录。工程查询覆盖磁盘备份，不包含未同步的浏览器项目。比对歌手、版本、画幅和修改时间，优先指定文件或匹配的工作台备份。将返回的 project 传给预览并保留原件。supported=true 的经典 NCM 可直接作为 audio 或匹配到的 song 交给 create/preview，由 MCP/CLI 在本机临时解密；supported=false 仅表示已发现但无法作为 audio 输入。没有素材时询问可用的工程或音频路径，提示用户可在工作台设置开启 Agent 本机备份。
- 没有匹配工程时，搜索用户配置的本地下载目录及子目录，使用可直接播放的授权音频和关联素材。若只有受保护文件，先确认 search 是否已把经典 NCM 标为 supported=true；损坏或不支持的新变体再请用户提供可用音频或工程。以工程实际音频时长为准，核对预览结果中的封面和歌词句数。同名 LRC 只有署名时按无可用歌词处理，保留动态频谱，不虚构歌词或断定歌曲为纯音乐。
- 用户说“导入后你发挥”时沿用已明确的封面、画幅和清晰度要求，自主选版、导出并验收。每个画幅单独检查构图。仅讲解流程、要求暂停或只要预览时不导出。

## 剪辑前检查歌词

用户要求下载后按歌名自动剪辑时，先预览可播放工程或本地音频及同名歌词。检查 lyrics、translated、language、first_time、last_time 和实际时长。missing 是未翻译的行数，不能证明原文缺句。中文歌无需默认补译。只有署名、无有效时间轴或疑似截断时检查原文，外语歌需要双语时检查译文。时间轴异常只作提示，不能仅凭尾奏长就判定缺词。

用户要求自动剪辑并补词或提取网易云歌词时，调用 mellow_extract_lyrics(link=单曲链接、分享文案或歌曲 ID)，优先用用户给的链接或已核实的 songId / song_id。缺少 ID 时用 mellow_netease_search(title,artist,local_lrc=同名有效歌词绝对路径) 搜索，未知实际时长不传 duration。本地无有效歌词时省略 local_lrc。优先使用 matched_bilingual_lrc 返回的 songId 调用 mellow_extract_lyrics；只代表配词匹配，不自动绑定下载版本。metadata 需核对歌手、歌名及版本，unresolved 则询问链接。若同名 LRC 无法解析，先提取并将结果作为显式 lyrics 传入。检查返回的歌手、歌名、版本、时间轴和 warning。明确匹配且有改善时把 lyrics_path 传给预览任务的 lyrics，另存新工程，再验收导出。保留原文件，不能用空译文或更差的结果覆盖已有双语。不要自动开启付费翻译。若当前 MCP 缺少此工具，先重新连接或启动新版独立 MCP 会话。

## 根据歌曲选择画面

- 自主创作时，用 `python -B "$D" analyze "本地音频路径"` 读取前 30 分钟的动态范围、快速音量上升频率和最响的连续 15 秒。demo 对应项目 media/demo.wav。结合已有歌词意象、封面和用户用途确定情绪方向。响度无法独立判断情绪，rises_per_second 不是 BPM，loud_window 仅作选段候选。没有听过音频就不要声称试听过。
- 未指定裁剪时保留全曲或工程原选段。短视频可用 clip 字符串 "15"、"30"、"60" 或 "chorus"，也可改用成对的 start、end 秒数。结合本地 LRC 句首、停顿校正边界，避免开头切入半个字。竖屏短片可用 9:16、30 FPS。
- 风景、地平线或文字需要保持正向时优先 classic 或 poster。中心构图、适合旋转的图案可用 vinyl。背景主导可用 loop。安静段落可用 film 配 fade，节奏突出可用 auto 配 bars，希望有空间感可用 cinema。歌词密集时减少光效，保留译文空间。
- 要求原创封面时调用当前 Agent 的生图工具，保存本地 PNG 或 JPG 传 cover。背景另传 background。保留中心主体和歌词留白。生图不可用时说明情况，可复用已有封面。可指定 lyrics 或用同名 LRC，translation 控制现有译文显示，不调用翻译服务。

## 试制与返工

1. 用户让你自由发挥时，比较两到三版不同构图或动效。固定音源、选段、比例和同一有歌词的时刻。批量制作先用代表曲试版。调用 mellow_preview，job 的 at 相对选段起点，save_project 设为 true。CLI 示例为 `.\MELLOW.cmd preview --demo --template classic --look film --ratio 9:16 --clip 15 --at 6 --save-project`。
2. 实际查看 PNG，核对 cut、lyrics、translated、missing。先排除主体被裁、歌词溢出、对比不足的版本，再按歌曲情绪和使用场景取舍。长句、明亮背景或转场附近可另抽帧。film 的片尾标题可能遮住末句，若仍在演唱，试用 outro=fade 或 none。观察到问题时只改相关参数并复查，说明具体取舍。看不到图片时说明未做视觉检查。
3. 需要视频时调用 mellow_create_video，job 传选中版本的 project 路径。外层 background 默认开启，保持会话，用 mellow_status 轮询 id 到 done、partial、failed 或 cancelled。要求停止时用 mellow_cancel。批量用 mellow_batch 的 items 数组并逐项核对结果。默认生成唯一文件，保留旧版本。

## 验收

执行 `python -B "$D" check "视频路径" --seconds 15`，将 15 换成实际目标时长。核对编解码、尺寸、帧率、音视频起止偏差和 review 中的黑帧、冻结、静音时间点。抽看开头、中段、结尾和可疑位置，区分有意淡出与故障。流时长一致不能证明逐字同步。发现可修复问题后另存新版并复验，同一问题最多自动返工两轮，仍有问题时保留可用版本并告知。不要自动重试付费生成。

交付视频、所选工程和必要的对比预览链接。用一句话解释选版依据，标明实际选段、缺失素材和未验证项。工程内含本地素材。
