"""Checks of the public stack from this machine, before any tunnel exists. Usage: python deploy/check_public.py
Talks to 127.0.0.1:8081 the way Tailscale Funnel does (PROXY protocol v2). Uses documentation addresses as visitors."""
import json
import socket
import struct
import subprocess
import sys
import uuid

PORT = 8081
failed = []


def check(name, ok, info=""):
    print("PASS" if ok else "FAIL", name, info)
    if not ok:
        failed.append(name)


def request(method, path, ip=None, body=b"", headers=None, length=None):
    """Raw HTTP so the PROXY header can go first. Returns the status, 0 if the server closed without an answer."""
    s = socket.create_connection(("127.0.0.1", PORT), timeout=30)
    if ip:
        s.sendall(b"\r\n\r\n\x00\r\nQUIT\n" + bytes([0x21, 0x11]) + struct.pack("!H", 12)
                  + socket.inet_aton(ip) + socket.inet_aton("127.0.0.1") + struct.pack("!HH", 40000, 443))
    head = {"Host": "demo", "Connection": "close", "Content-Type": "application/json",
            "Content-Length": str(length if length is not None else len(body)), **(headers or {})}
    s.sendall(f"{method} {path} HTTP/1.1\r\n".encode() + "".join(f"{k}: {v}\r\n" for k, v in head.items()).encode() + b"\r\n" + body)
    data = b""
    try:
        while chunk := s.recv(65536):
            data += chunk
    except OSError:
        pass
    return int(data.split()[1]) if data.startswith(b"HTTP/") else 0


def login(ip, user, **headers):
    return request("POST", "/api/v1/auth/login", ip, json.dumps({"username": user, "password": "wrong-password"}).encode(), headers)


ports = subprocess.run(["docker", "ps", "--filter", "label=com.docker.compose.project=pbl6-public", "--format", "{{.Names}} {{.Ports}}"],
                       capture_output=True, text=True, check=True).stdout.splitlines()
published = [p for line in ports for p in line.split(" ", 1)[1].split(", ") if "->" in p]
check("only 127.0.0.1:8081 is published", published == [f"127.0.0.1:{PORT}->8081/tcp"], str(published))
check("the site answers through the tunnel port", request("GET", "/", "203.0.113.1") == 200)
check("the API is up", request("GET", "/api/v1/health/ready", "203.0.113.1") == 200)
check("a connection without PROXY protocol is refused", request("GET", "/") in (0, 400))

# 20 failures lock an address. Forging X-Forwarded-For must neither avoid the lock nor lock somebody else.
run = uuid.uuid4().hex[:8]
bad, other = f"198.51.100.{uuid.uuid4().int % 250 + 1}", "203.0.113.77"
codes = [login(bad, f"nobody-{run}-{i}", **{"X-Forwarded-For": f"192.0.2.{i}"}) for i in range(22)]
check("forged X-Forwarded-For does not avoid the login limit", codes[0] == 401 and codes[-1] == 429, str(codes))
check("another visitor is not locked out", login(other, f"nobody-{run}") == 401)

path = f"/api/v1/cases/{uuid.uuid4()}/volumes/dwi"
check("upload without signing in is refused before the body is sent", request("PUT", path, "203.0.113.5", length=500_000_000) == 401)
check("large body elsewhere is refused", request("POST", "/api/v1/auth/login", "203.0.113.5", length=50_000_000) == 413)
sys.exit(f"{len(failed)} failed" if failed else 0)
