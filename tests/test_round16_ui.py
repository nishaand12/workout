"""Run the round 16 UI checks: Ctrl+click selection, completing a chain, held redraws while dictating, and reminder times."""
import os
import subprocess
import unittest


class Round16UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round16_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 16 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
