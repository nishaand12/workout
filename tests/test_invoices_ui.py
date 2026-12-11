"""Run the Payments page UI checks: invoice details, schedules, one-off invoices and their actions."""
import os
import subprocess
import unittest


class InvoicesUiScriptTests(unittest.TestCase):
    def test_node_suite(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        script = os.path.join(root, "tests", "invoices_ui.test.js")
        result = subprocess.run(["node", script], cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
        self.assertIn("invoices ui tests passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
