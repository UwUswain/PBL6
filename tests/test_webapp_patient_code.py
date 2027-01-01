"""Patient code module (8 random digits + Luhn): generation, validation, the errors it catches and the one it cannot."""

import unittest

import tests.webapp_env  # noqa: F401  (puts webapp/backend on sys.path)
from app.patient_code import display, luhn_digit, new_code, normalize

EXAMPLE = "482910379"  # body 48291037, worked example in the design note: S = 31, check digit 9


class PatientCodeTest(unittest.TestCase):
    def test_worked_example(self):
        self.assertEqual(luhn_digit("48291037"), "9")
        self.assertEqual(normalize(EXAMPLE), EXAMPLE)
        self.assertIsNone(normalize("482910389"))  # 7 typed as 8
        self.assertEqual(display(EXAMPLE), "482 910 379")

    def test_typed_forms(self):
        for typed in ("482 910 379", "482-910-379", " 482910379 ", "482\u00a0910\u00a0379"):
            self.assertEqual(normalize(typed), EXAMPLE, typed)
        for bad in ("", "48291037", "4829103790", "48291037x", "BN001", "bn-482910379",
                    "\u0664\u0668\u0662\u0669\u0661\u0660\u0663\u0667\u0669",  # Arabic-Indic digits pass isdigit()
                    "48291037\u00b2"):
            self.assertIsNone(normalize(bad), bad)
        body = "08291037"
        self.assertIsNone(normalize(body + luhn_digit(body)))  # valid checksum, but new codes never start with 0

    def test_every_single_digit_error_is_caught(self):
        for code in [EXAMPLE] + [new_code() for _ in range(50)]:
            for i in range(9):
                for d in "0123456789":
                    if d != code[i]:
                        self.assertIsNone(normalize(code[:i] + d + code[i + 1:]), (code, i, d))

    def test_adjacent_swaps_are_caught_except_09_90(self):
        blind = 0
        for code in [EXAMPLE, "10900000" + luhn_digit("10900000")] + [new_code() for _ in range(200)]:
            for i in range(8):
                a, b = code[i], code[i + 1]
                swapped = code[:i] + b + a + code[i + 2:]
                if a == b or swapped[0] == "0":
                    continue
                if {a, b} == {"0", "9"}:
                    self.assertEqual(normalize(swapped), swapped)  # Luhn's known blind spot: 0 and 9 both count 9 when doubled
                    blind += 1
                else:
                    self.assertIsNone(normalize(swapped), (code, i))
        self.assertGreater(blind, 0)  # the blind-spot branch really ran

    def test_new_codes(self):
        codes = [new_code() for _ in range(2000)]
        for c in codes:
            self.assertEqual(normalize(c), c)
            self.assertRegex(c, r"^[1-9][0-9]{8}$")
        self.assertGreater(len(set(codes)), 1990)  # random, not a counter (a clash is possible; the database decides)


if __name__ == "__main__":
    unittest.main()
