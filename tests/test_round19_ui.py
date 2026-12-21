"""Run the round 19 UI checks: three picture links on handouts, and quick add by voice or typing."""
import os
import subprocess
import unittest


class Round19UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round19_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 19 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
