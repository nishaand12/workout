"""Run the round 13 to 15 UI checks: visual exercise search, cues, saved programs, patient links, reminders."""
import os
import subprocess
import unittest


class Round13To15UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round13_15_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 13-15 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
