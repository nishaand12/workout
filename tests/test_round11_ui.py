"""Run the round 11 UI checks: typed set counts, three boxes per week, history, notes, threads, and the bell."""
import os
import subprocess
import unittest


class Round11UiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "round11_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("round 11 ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
