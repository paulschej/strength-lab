import os
import socket
import socketserver
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer

import app_wsgi
import supabase_store


class ThreadingWSGIServer(socketserver.ThreadingMixIn, WSGIServer):
    daemon_threads = True
    allow_reuse_address = True


def get_local_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")
    mode = "Supabase (Cloud Auth + RLS)" if supabase_store.is_enabled() else "Local SQLite"
    server = ThreadingWSGIServer((host, port), WSGIRequestHandler)
    server.set_app(app_wsgi.application)
    ip = get_local_ip()
    print("=" * 56)
    print(f"  Strength Lab — {mode}")
    print(f"  Mac:    http://localhost:{port}")
    print(f"  Mobile: http://{ip}:{port}  (same Wi-Fi)")
    print("=" * 56)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
