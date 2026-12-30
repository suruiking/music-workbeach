"""Local-only Mellow preview. Run from any working directory."""
import http.server
import pathlib
import shutil
import urllib.parse
import urllib.request
import webbrowser
import json
import os
import struct
import sys
import threading
import lyrics_service
import lyrics_link
import local_music
import project_store
try:
    import ncmdump
except ModuleNotFoundError as error:
    if error.name != 'ncmdump':
        raise
    ncmdump = None

PROJECT_LOCK = threading.Lock()

ROOT = pathlib.Path(__file__).resolve().parent
ADDRESS = ('127.0.0.1', 53033)
URL = 'http://%s:%d/' % ADDRESS
NCM_LOCK = threading.BoundedSemaphore(1)
MUSIC_LOCK = threading.BoundedSemaphore(1)

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json_response(self, status, obj):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.end_headers()
        self.wfile.write(data)

    def ncm_response(self, result):
        cover = result['cover']
        header = json.dumps({
            'format': result['format'], 'title': result['title'], 'artist': result['artist'],
            'album': result['album'], 'duration': result['duration'],
            'cover': result['cover_mime'], 'audioSize': len(result['audio']),
            'coverSize': len(cover),
        }, ensure_ascii=False).encode()
        if len(header) > 1000000:
            return self.json_response(500, {'error': 'NCM 歌曲信息异常，无法导入。'})
        self.send_response(200)
        self.send_header('Content-Type', 'application/vnd.mellow.ncm')
        self.send_header('Content-Length', str(4 + len(header) + len(result['audio']) + len(cover)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.end_headers()
        self.wfile.write(struct.pack('>I', len(header)))
        self.wfile.write(header)
        self.wfile.write(result['audio'])
        if cover:
            self.wfile.write(cover)

    def music_response(self, ident):
        resolved = local_music.file_for_id(ident)
        if not resolved:
            return self.json_response(404, {'error': '音频文件不存在或已被移动。'})
        path, mime = resolved
        try:
            size = path.stat().st_size
            handle = path.open('rb')
        except OSError:
            return self.json_response(404, {'error': '音频文件无法读取。'})
        with handle:
            self.send_response(200)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(size))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
            self.end_headers()
            try:
                shutil.copyfileobj(handle, self.wfile, 64 * 1024)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path in ('/api/music/file','/api/music/cover'):
            if (self.headers.get('Host') != URL.split('/')[2]
                    or self.headers.get('X-Mellow-Music') != '1'):
                return self.send_error(403)
            ident = (urllib.parse.parse_qs(url.query).get('id') or [''])[0]
            if url.path == '/api/music/cover':
                resolved = local_music.file_for_id(ident)
                try:
                    image = local_music.embedded_jpeg(resolved[0]) if resolved else None
                except OSError:
                    image = None
                if not image:
                    return self.json_response(404, {'error':'未找到内嵌封面'})
                self.send_response(200)
                self.send_header('Content-Type', 'image/jpeg')
                self.send_header('Content-Length', str(len(image)))
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
                self.end_headers()
                self.wfile.write(image)
                return
            return self.music_response(ident)
        if url.path == '/api/lyrics' and self.headers.get('Host') == URL.split('/')[2]:
            return self.json_response(200, dict(rows=lyrics_service.catalogue(),
                configured=bool(os.environ.get('DEEPSEEK_API_KEY','').strip())))
        super().do_GET()

    def do_POST(self):
        if self.path == '/api/agent/backup':
            if (self.headers.get('Host') != URL.split('/')[2]
                    or self.headers.get('Origin') != URL.rstrip('/')
                    or self.headers.get('X-Mellow-Backup') != '1'
                    or self.headers.get_content_type() != 'application/octet-stream'):
                return self.json_response(403, {'error': '仅限本机工作台'})
            try:
                self.connection.settimeout(60)
                with PROJECT_LOCK:
                    result = project_store.save(self.rfile, int(self.headers.get('Content-Length','0')))
                return self.json_response(200, result)
            except (TypeError, ValueError, KeyError, RecursionError):
                return self.json_response(400, {'error': '请检查工程格式及大小（上限 512 MB）'})
            except OSError:
                return self.json_response(500, {'error': '写入本地工程备份失败'})
        if self.path == '/api/ncmdump':
            if ncmdump is None:
                return self.json_response(415, {'error': '当前安装只支持普通音频，请使用 WAV 或 MP3 等文件'})
            if (self.headers.get('Host') != URL.split('/')[2]
                    or self.headers.get('Origin') != URL.rstrip('/')
                    or self.headers.get_content_type() != 'application/octet-stream'
                    or self.headers.get('X-Mellow-Ncm') != '1'):
                return self.json_response(403, {'error': '仅允许从本机 MELLOW 页面解密 NCM。'})
            try:
                size = int(self.headers.get('Content-Length', '0'))
            except ValueError:
                return self.json_response(400, {'error': 'NCM 上传长度无效。'})
            if size <= 0:
                return self.json_response(400, {'error': 'NCM 文件为空或上传长度缺失。'})
            if size > ncmdump.MAX_FILE_BYTES:
                return self.json_response(413, {'error': 'NCM 文件超过 512 MB 上限。'})
            data = self.rfile.read(size)
            if len(data) != size:
                return self.json_response(400, {'error': 'NCM 上传不完整，请重试。'})
            try:
                with NCM_LOCK:
                    result = ncmdump.decrypt(data)
            except ncmdump.NcmError as error:
                return self.json_response(422, {'error': str(error)})
            except Exception as error:
                self.log_error('NCM decode failed: %r', error)
                return self.json_response(500, {'error': 'NCM 解密失败，请检查文件后重试。'})
            return self.ncm_response(result)
        if self.path == '/api/music/scan':
            if (self.headers.get('Host') != URL.split('/')[2]
                    or self.headers.get('Origin') != URL.rstrip('/')
                    or self.headers.get_content_type() != 'application/json'
                    or self.headers.get('X-Mellow-Music') != '1'):
                return self.json_response(403, {'error': '仅允许从本机 MELLOW 页面扫描音乐目录。'})
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 4000:
                    raise ValueError()
                json.loads(self.rfile.read(size))
            except (ValueError, TypeError):
                return self.json_response(400, {'error': '扫描请求格式无效。'})
            try:
                with MUSIC_LOCK:
                    result = local_music.auto_scan()
                result['auto'] = True
            except local_music.MusicScanError as error:
                return self.json_response(400, {'error': str(error)})
            except Exception as error:
                self.log_error('Music scan failed: %r', error)
                return self.json_response(500, {'error': '扫描本地音乐失败，请稍后重试。'})
            return self.json_response(200, result)
        if self.path in ('/api/lyrics/link', '/api/lyrics/search'):
            search = self.path.endswith('/search')
            if (self.headers.get('Host') != URL.split('/')[2]
                    or self.headers.get('Origin') != URL.rstrip('/')
                    or self.headers.get_content_type() != 'application/json'
                    or self.headers.get('X-Mellow-Lyrics') != '1'):
                return self.json_response(403, {'error': '仅允许从本机 MELLOW 页面提取歌词。'})
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 20000:
                    raise ValueError()
                payload = json.loads(self.rfile.read(size))
                if search:
                    title, artist = payload['title'], payload.get('artist','')
                    if not isinstance(title,str) or not isinstance(artist,str):
                        raise ValueError()
                else:
                    text = payload['link']
            except (ValueError, KeyError, TypeError):
                return self.json_response(400, {'error': '请输入歌名和歌手。' if search else '请提交有效的网易云歌曲链接。'})
            try:
                result = lyrics_link.search_songs(title,artist,limit=10) if search else lyrics_link.fetch(text)
            except lyrics_link.LyricLinkError as error:
                return self.json_response(error.status, {'error': error.message})
            except Exception as error:
                self.log_error('Lyric link fetch failed: %r', error)
                return self.json_response(500, {'error': '歌词提取失败，请稍后重试。'})
            return self.json_response(200, result)
        if (self.path != '/api/translate' or self.headers.get('Host') != URL.split('/')[2]
                or self.headers.get('Origin') != URL.rstrip('/')
                or self.headers.get_content_type() != 'application/json'
                or self.headers.get('X-Mellow-Translate') != '1'):
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 100000:
                raise ValueError()
            payload = json.loads(self.rfile.read(size))
            lines = payload['lines']
        except (KeyError, TypeError, ValueError):
            return self.send_error(400)
        self.json_response(*lyrics_service.translate(lines))

    def list_directory(self, path):
        self.send_error(404)

    def send_head(self):
        path = pathlib.Path(self.translate_path(self.path)).resolve()
        if self.headers.get('Host') != URL.split('/')[2] or not path.is_relative_to(ROOT):
            self.send_error(403)
            return
        relative = path.relative_to(ROOT).as_posix()
        if not (relative in ('.','index.html','home.js','home.css','one','media/catalog.json',
                             'media/cover.jpg','media/demo.wav','media/demo.lrc')
                or relative.startswith('one/') and path.suffix in ('.js','.html','.css')
                or relative.startswith('media/projects/') and path.suffix.lower() in ('.json','.lrc','.jpg','.png','.mp3','.wav','.flac')):
            self.send_error(404)
            return
        return super().send_head()

class LocalServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = False

def main():
    if "--check" in sys.argv:
        for name in ("index.html", "home.js", "one/index.html", "one/library.js", "one/editor.js"):
            if not (ROOT / name).is_file():
                raise FileNotFoundError(name)
        print("MELLOW web files ready | Python", sys.version.split()[0])
        return
    try:
        server = LocalServer(ADDRESS, Handler)
    except OSError:
        with urllib.request.urlopen(URL, timeout=3) as response:
            if b'MELLOW' not in response.read(4096):
                raise RuntimeError('Port 53033 is already in use')
        if "--no-browser" not in sys.argv: webbrowser.open(URL)
        return
    print('MELLOW', URL, ' | Ctrl+C to stop')
    if '--no-browser' not in sys.argv: webbrowser.open(URL)
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == '__main__':
    main()
