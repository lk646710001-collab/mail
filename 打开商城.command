#!/usr/bin/python3
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import time

SCRIPT = Path(__file__).resolve()
ROOT = SCRIPT.parent
HOST, PORT = '127.0.0.1', 52362
URL = f'http://{HOST}:{PORT}/mail/'
PROJECT = sha256(str(ROOT).encode()).hexdigest()
SESSION = 'expert-mail-52362'
DOCS = {ROOT / 'plan.md'} | {ROOT / f'plan-v{v}-{kind}.md'
                              for v in (1, 2, 3) for kind in ('product', 'technical')}


class Preview(SimpleHTTPRequestHandler):
    def send_head(self):
        path = self.path.partition('?')[0]
        if path in ('/', '/mail'):
            self.send_response(302)
            self.send_header('Location', '/mail/')
            self.end_headers()
            return
        if not path.startswith('/mail/'):
            return self.send_error(404)
        self.path = '/' + (path[len('/mail/'):] or 'index.html')
        file = Path(self.translate_path(self.path)).resolve()
        if (ROOT not in file.parents or not file.is_file()
                or any(part.startswith('.') for part in file.relative_to(ROOT).parts)
                or file.suffix not in {'.html', '.css', '.js', '.webp'} and file not in DOCS):
            return self.send_error(404)
        return super().send_head()

    def end_headers(self):
        self.send_header('X-Mall-Preview', PROJECT)
        super().end_headers()


def running():
    conn = HTTPConnection(HOST, PORT, timeout=1)
    try:
        conn.request('HEAD', '/mail/')
        response = conn.getresponse()
        return response.status == 200 and response.getheader('X-Mall-Preview') == PROJECT
    except (OSError, HTTPException):
        return False
    finally:
        conn.close()


if sys.argv[1:] == ['--serve']:
    with ThreadingHTTPServer((HOST, PORT), Preview) as server:
        server.serve_forever()
else:
    if not running():
        subprocess.run(['/usr/bin/screen', '-dmS', SESSION, str(SCRIPT), '--serve'],
                       cwd=ROOT, check=True)
        for _ in range(50):
            time.sleep(0.1)
            if running():
                break
        else:
            subprocess.run(['/usr/sbin/lsof', '-nP', f'-iTCP:{PORT}', '-sTCP:LISTEN'])
            sys.exit(f'商城启动失败，请检查端口 {PORT} 是否被占用。')
    print(f'商城工作台 {URL}')
    subprocess.run(['/usr/bin/open', URL], check=True)
