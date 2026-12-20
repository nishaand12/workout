"""Run the round 18 UI checks: chain selection, bulk edit, set ranges, redo, the handout calendar, and word red flags."""
import os
import subprocess
import unittest


class Round18UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round18_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 18 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
