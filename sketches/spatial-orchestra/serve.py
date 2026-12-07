from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class PreviewHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        path = urlsplit(self.path).path
        if not Path(path).suffix or Path(path).suffix in {'.html', '.js', '.css'}:
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    handler = partial(PreviewHandler, directory=Path(__file__).resolve().parent)
    with ThreadingHTTPServer(('127.0.0.1', 8766), handler) as server:
        print('Spatial Orchestra is available at http://127.0.0.1:8766/', flush=True)
        server.serve_forever()
