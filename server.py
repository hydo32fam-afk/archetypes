import http.server
import socket
import sys

PORT = 8765

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

class SingleInstanceServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = False

if __name__ == '__main__':
    try:
        httpd = SingleInstanceServer(('127.0.0.1', PORT), NoCacheHandler)
    except OSError:
        # Another instance is already serving on 8765 — exit cleanly
        sys.exit(0)
    with httpd:
        print(f'Archetypes server running at http://127.0.0.1:{PORT} (no-cache)')
        httpd.serve_forever()
