#!/usr/bin/env python3
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def _set_headers(self):
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()

    def do_POST(self):
        length = int(self.headers.get('Content-Length', '0') or '0')
        body = self.rfile.read(length) if length else b''
        try:
            data = json.loads(body.decode('utf-8') or '{}')
        except Exception:
            data = {}

        if self.path.endswith('/chat/completions'):
            # Return a minimal OpenAI-like response with usage.completion_tokens
            resp = {
                "id": "chatcmpl-abc123",
                "object": "chat.completion",
                "choices": [{"index":0, "message": {"role":"assistant","content":"hello"}}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 34, "total_tokens": 46}
            }
        elif self.path.endswith('/embeddings'):
            # Minimal embeddings-like response with usage.prompt_tokens
            resp = {
                "data": [{"embedding": [0.1, 0.2, 0.3], "index": 0}],
                "usage": {"prompt_tokens": 17}
            }
        else:
            resp = {"ok": True}

        self._set_headers()
        self.wfile.write(json.dumps(resp).encode('utf-8'))

def run(addr='127.0.0.1', port=5999):
    httpd = HTTPServer((addr, port), Handler)
    print(f"mock vllm listening on http://{addr}:{port}")
    httpd.serve_forever()

if __name__ == '__main__':
    run()

