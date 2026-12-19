"""Every error message the API can send has a Vietnamese translation in the frontend (lib/errors.ts)."""

from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1] / "webapp"
ERRORS_TS = (ROOT / "frontend/src/lib/errors.ts").read_text(encoding="utf-8")


def api_messages() -> list[tuple[bool, str]]:
    """(is_f_string, text) of every user-facing HTTPException detail (4xx, and 507 storage quota) in the backend."""
    found = []
    for py in (ROOT / "backend/app").rglob("*.py"):
        for f, text in re.findall(r'HTTPException\(\s*(?:4\d\d|507),\s*(f?)"([^"]+)"', py.read_text(encoding="utf-8")):
            found.append((f == "f", text))
    return found


def ts_string(s: str) -> str:
    return s.replace("\\'", "'")


class MessagesTest(unittest.TestCase):
    def test_every_api_message_is_translated(self):
        keys = {ts_string(k) for k in re.findall(r"^\s+'((?:[^'\\]|\\.)+)':", ERRORS_TS, re.M)}
        keys |= set(re.findall(r'^\s+"([^"]+)":', ERRORS_TS, re.M))
        patterns = [re.compile(p) for p in re.findall(r"^\s+\[/(.+?)/,", ERRORS_TS, re.M)]
        messages = api_messages()
        self.assertGreater(len(messages), 40)
        missing = []
        for is_f, text in messages:
            # f-strings: fill each {placeholder} with a sample value before matching the patterns
            sample = re.sub(r"\{[^}]+\}", "12", text) if is_f else text
            if sample not in keys and not any(p.search(sample) for p in patterns):
                missing.append(text)
        self.assertEqual(missing, [], "add these to VI or VI_PATTERNS in frontend/src/lib/errors.ts")


if __name__ == "__main__":
    unittest.main()
