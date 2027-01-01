"""Patient codes: 8 random digits (never a leading 0) plus one Luhn check digit, stored as 9 digits, shown 3-3-3.

POST /patients issues one when no code is sent. Codes typed by doctors before this (free text such as BN001) stay as they are;
uniqueness is the database's UNIQUE constraint, so a caller retries on a clash instead of checking first.
"""

import secrets


def luhn_digit(body: str) -> str:
    """The check digit for a string of digits: double every second digit from the right, starting with the last."""
    total = 0
    for i, ch in enumerate(reversed(body)):
        d = int(ch) * (2 if i % 2 == 0 else 1)
        total += d - 9 if d > 9 else d
    return str((10 - total % 10) % 10)


def new_code() -> str:
    body = str(10**7 + secrets.randbelow(9 * 10**7))  # 10000000..99999999: 90 million bodies
    return body + luhn_digit(body)


def normalize(text: str) -> str | None:
    """The 9 digits of a typed code (spaces and dashes dropped), or None when it is not a valid new-style code."""
    s = "".join(text.split()).replace("-", "")
    if len(s) != 9 or not (s.isascii() and s.isdigit()) or s[0] == "0":
        return None
    return s if luhn_digit(s[:-1]) == s[-1] else None


def display(code: str) -> str:
    return f"{code[:3]} {code[3:6]} {code[6:]}"
