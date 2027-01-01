"""Every error message the API can send has a stable code (backend app/errors.py) and a Vietnamese translation in
the frontend (lib/errors.ts), and the answer carries that code next to the unchanged message."""

from pathlib import Path
import re
import unittest

from tests import webapp_env  # noqa: F401  (environment before importing app)

ROOT = Path(__file__).resolve().parents[1] / "webapp"
ERRORS_TS = (ROOT / "frontend/src/lib/errors.ts").read_text(encoding="utf-8")


def api_messages() -> list[tuple[bool, str]]:
    """(is_f_string, text) of every user-facing HTTPException detail (4xx, and 507 storage quota) in the backend."""
    found = []
    for py in (ROOT / "backend/app").rglob("*.py"):
        for f, text in re.findall(r'HTTPException\(\s*(?:4\d\d|507),\s*(f?)"([^"]+)"', py.read_text(encoding="utf-8")):
            found.append((f == "f", text))
    return found


def sample(is_f: bool, text: str) -> str:
    """f-strings: fill each {placeholder} with a sample value."""
    return re.sub(r"\{[^}]+\}", "12", text) if is_f else text


def ts_string(s: str) -> str:
    return s[1:-1].replace("\\'", "'")


# Rows of lib/errors.ts: ['code', 'English' or "English", 'Vietnamese'] and ['code', /pattern/, (m) => ...]
TS_ROWS = {code: ts_string(en) for code, en in re.findall(r"^\s+\['([a-z0-9_]+)', ('(?:[^'\\]|\\.)*'|\"[^\"]*\"), '", ERRORS_TS, re.M)}
TS_PATTERNS = {code: re.compile(p) for code, p in re.findall(r"^\s+\['([a-z0-9_]+)', /(.+?)/, ", ERRORS_TS, re.M)}


class MessagesTest(unittest.TestCase):
    def test_every_api_message_has_a_code_and_a_translation(self):
        from app.errors import code_for

        messages = api_messages()
        self.assertGreater(len(messages), 40)
        self.assertGreater(len(TS_ROWS), 40)
        self.assertEqual(len(TS_PATTERNS), 6)
        missing = []
        for is_f, text in messages:
            code, s = code_for(sample(is_f, text)), sample(is_f, text)
            if code is None:
                missing.append(("no code in app/errors.py", text))
            elif code in TS_ROWS:
                if TS_ROWS[code] != s:  # the English fallback key must stay the API's own text
                    missing.append(("lib/errors.ts has other English for " + code, text))
            elif code not in TS_PATTERNS or not TS_PATTERNS[code].search(s):
                missing.append(("no Vietnamese in lib/errors.ts for " + code, text))
        self.assertEqual(missing, [])

    def test_every_code_in_the_backend_is_known_to_the_frontend(self):
        from app.errors import CODES, PATTERNS

        self.assertEqual(set(CODES.values()) - set(TS_ROWS), set())
        self.assertEqual({code for _, code in PATTERNS} - set(TS_PATTERNS), set())

    def test_answer_carries_the_code_and_keeps_detail_and_headers(self):
        from fastapi.testclient import TestClient

        from app.main import app

        c = TestClient(app)
        r = c.post("/api/v1/auth/login", json={"username": "nobody-here", "password": "x"})
        self.assertEqual((r.status_code, r.json()), (401, {"detail": "Invalid username or password", "code": "invalid_credentials"}))
        r = c.get("/api/v1/auth/me")
        self.assertEqual((r.json()["code"], r.headers.get("www-authenticate")), ("not_authenticated", "Bearer"))
        r = c.get("/api/v1/no-such-route")  # not one of ours: FastAPI's answer as before, no code
        self.assertEqual((r.status_code, r.json()), (404, {"detail": "Not Found"}))
        r = c.post("/api/v1/auth/login", json={})  # validation errors keep FastAPI's list
        self.assertEqual((r.status_code, "code" in r.json(), type(r.json()["detail"])), (422, False, list))


if __name__ == "__main__":
    unittest.main()
