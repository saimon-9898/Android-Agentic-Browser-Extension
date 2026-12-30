#!/usr/bin/env python3
"""A2BE live bridge: push agent commands to the extension with <100ms latency.

  Agent  --POST /cmd---->  this server  --SSE /events-->  background.js  -->  tab
  Tab    --POST /report->  this server  (fast ack; full result also goes to
                                        the OpenCode Live Control session)

Zero dependencies (Python stdlib). Loopback only.

  python3 tools/live-bridge/server.py            # listen 127.0.0.1:4098
  curl -XPOST localhost:4098/cmd -d '{"id":"1","action":"screen"}'
  curl localhost:4098/reports                    # fast acks from tabs
"""
import json, queue, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST, PORT = "127.0.0.1", 4098
subscribers = []          # list[queue.Queue]
reports = []              # list[dict]
lock = threading.Lock() if False else None
import threading
lock = threading.Lock()

class H(BaseHTTPRequestHandler):
    def _json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self):
        self._json({}, 204)
    def do_GET(self):
        if self.path.startswith("/events"):
            q = queue.Queue()
            with lock: subscribers.append(q)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(b": connected\n\n"); self.wfile.flush()
            try:
                while True:
                    try:
                        data = q.get(timeout=15)
                        self.wfile.write(("data: " + data + "\n\n").encode()); self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": keepalive\n\n"); self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                with lock:
                    if q in subscribers: subscribers.remove(q)
        elif self.path.startswith("/reports"):
            self._json({"reports": reports[-50:]})
        elif self.path.startswith("/ping"):
            self._json({"ok": True, "subscribers": len(subscribers)})
        else:
            self._json({"ok": True})
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        try: body = json.loads(raw or b"{}")
        except Exception: body = {}
        if self.path.startswith("/cmd"):
            payload = json.dumps(body)
            with lock: targets = list(subscribers)
            for q in targets: q.put(payload)
            self._json({"ok": True, "subscribers": len(targets), "at": time.time()})
        elif self.path.startswith("/report"):
            body["_at"] = time.time()
            with lock: reports.append(body)
            self._json({"ok": True})
        else:
            self._json({"ok": True})
    def log_message(self, *a): pass

if __name__ == "__main__":
    print(f"a2be live bridge on http://{HOST}:{PORT} (POST /cmd, GET /events, POST /report)", flush=True)
    ThreadingHTTPServer((HOST, PORT), H).serve_forever()
