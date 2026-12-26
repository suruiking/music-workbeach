"""Local-only Mellow preview. Run from any working directory."""
import http.server
import pathlib
import urllib.request
import webbrowser
import json
import os
import sys
import lyrics_service

ROOT = pathlib.Path(__file__).resolve().parent
ADDRESS = ('127.0.0.1', 53033)
URL = 'http://%s:%d/' % ADDRESS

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

    def do_GET(self):
        if self.path == '/api/lyrics' and self.headers.get('Host') == URL.split('/')[2]:
            return self.json_response(200, dict(rows=lyrics_service.catalogue(),
                configured=bool(os.environ.get('DEEPSEEK_API_KEY','').strip())))
        super().do_GET()

    def do_POST(self):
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
        if self.headers.get('Host') != '127.0.0.1:53033' or not path.is_relative_to(ROOT):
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
