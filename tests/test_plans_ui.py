"""Run the UI checks for the Plan page: what a gym pays for wourkout."""
import os
import subprocess
import unittest


class PlansUiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "plans_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("plans ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
