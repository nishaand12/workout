"""Run the round 24 UI checks: Apple Health and deleting your account."""
import os
import subprocess
import unittest


class Round24UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round24_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 24 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
