"""Round 18: red flags on words in a typed answer, and a range of sets."""
import json
import unittest
from types import SimpleNamespace

try:
    import test_round11 as r11
except ImportError:  # run as tests.test_round18
    from tests import test_round11 as r11

from app import crud, notify  # noqa: E402

_Helpers = type("_Helpers", (), {
    name: value for name, value in vars(r11.Round11Tests).items() if not name.startswith("test_")
})


class WordFlagRuleTests(unittest.TestCase):

    def test_words_match_at_the_start_of_a_word_in_any_case(self):
        rule = {"op": "words", "value": "pain, sharp, light headed"}
        for answer in ("Knee PAIN after squats", "painful", "a Sharp twinge", "felt light  headed", "no.pain?"):
            self.assertTrue(notify._is_flagged(rule, answer), answer)
        for answer in ("Went to Spain", "all good", "", "headed home light"):
            self.assertFalse(notify._is_flagged(rule, answer), answer)

    def test_the_list_is_tidied_and_an_empty_one_is_no_flag(self):
        self.assertEqual(notify.flag_words(" Pain ,, sharp;pain\n dizzy  spell "), ["Pain", "sharp", "dizzy spell"])
        prefs = notify.normalize_prefs({"flags": {
            "5": {"op": "words", "value": " pain ,sharp, "},
            "6": {"op": "words", "value": " , "},
            "7": {"op": "words", "value": "x" * 400},
        }})
        self.assertEqual(prefs["flags"]["5"], {"op": "words", "value": "pain, sharp"})
        self.assertNotIn("6", prefs["flags"])
        self.assertEqual(len(prefs["flags"]["7"]["value"]), notify.FLAG_WORDS_MAX)
        # A symbol in a word is matched as typed, not as a pattern.
        self.assertTrue(notify._is_flagged({"op": "words", "value": "a+b"}, "did a+b today"))
        self.assertFalse(notify._is_flagged({"op": "words", "value": "a+b"}, "aab"))


class WordFlagTests(_Helpers, unittest.TestCase):

    def test_a_typed_answer_with_a_flagged_word_reaches_the_coach(self):
        auth, team_id = self._gym_coach()
        rows = self._athletes(auth, team_id, ["Ana Diaz"])
        calendar_id = self._calendar_with(auth, [rows[0]["user"]["id"]])
        ana_auth = self._login(rows[0])
        sore = self.client.post("/api/questions", json={"text": f"Anything sore {self.stamp}?", "answer_type": "text"}, headers=auth).json()
        form = self.client.post("/api/questionnaires", json={"name": f"Body {self.stamp}", "question_ids": [sore["id"]]}, headers=auth).json()
        workout = self._workout(auth, "Check in", "2026-11-02", [form["id"]], sets=1)
        self._assign(auth, workout, calendar_id, "2026-11-02")
        row = workout["exercises"][0]["id"]
        session = self._session(ana_auth, workout)

        url = f"/api/notifications/questions/{sore['id']}/flag"
        empty = self.client.put(url, json={"op": "words", "value": " , "}, headers=auth)
        self.assertEqual(empty.status_code, 400, empty.text)
        self.assertIn("word", empty.json()["detail"])
        flag = self.client.put(url, json={"op": "words", "value": "Pain, sharp ,pain"}, headers=auth)
        self.assertEqual(flag.status_code, 200, flag.text)
        self.assertEqual(flag.json()["prefs"]["flags"], {str(sore["id"]): {"op": "words", "value": "Pain, sharp"}})
        mode = self.client.put(f"/api/notifications/questionnaires/{form['id']}", json={"mode": "flagged"}, headers=auth)
        self.assertEqual(mode.status_code, 200, mode.text)

        def answer(value):
            self._log(ana_auth, session, row, 1, 0, reps=0, details=json.dumps({"athlete": {f"q{sore['id']}": value}}))

        answer("Feeling great, trip to Spain was restful")
        self.assertEqual(self._told(auth)["items"], [])
        answer("Left knee is painful on stairs")
        told = self._told(auth)["items"]
        self.assertEqual([n["flagged"] for n in told], [True])
        self.assertIn("painful", told[0]["body"])
        # Answered again without the word: the alert is withdrawn.
        answer("Fine now")
        self.assertEqual(self._told(auth)["items"], [])


class SetRangeTests(unittest.TestCase):

    def _row(self, sets, notes="", category="Strength"):
        return SimpleNamespace(prescribed_sets=sets, notes=notes, exercise=SimpleNamespace(category=category))

    def test_the_fewest_sets_of_a_range_finish_the_exercise(self):
        self.assertEqual(crud._sets_to_finish(self._row(5)), 5)
        self.assertEqual(crud._sets_to_finish(self._row(5, "Keep tall\nFlags:perSide\nSetsMin:3\nRests:60,60,60,60,60")), 3)
        # A fewest that is not below the most, or is not a number, is no range.
        self.assertEqual(crud._sets_to_finish(self._row(5, "SetsMin:5")), 5)
        self.assertEqual(crud._sets_to_finish(self._row(5, "SetsMin:9")), 5)
        self.assertEqual(crud._sets_to_finish(self._row(5, "SetsMin:0")), 5)
        self.assertEqual(crud._sets_to_finish(self._row(5, "SetsMin:few")), 5)
        self.assertEqual(crud._sets_to_finish(self._row(5, "SetsMin:3", category="Notes")), 0)

    def test_progress_counts_the_exercise_done_at_the_fewest(self):
        row = self._row(5, "SetsMin:3")
        row.id = 1
        workout = SimpleNamespace(exercises=[row])
        logs = lambda n: SimpleNamespace(set_logs=[
            SimpleNamespace(workout_exercise_id=1, set_number=i + 1, completed=True) for i in range(n)
        ])
        self.assertEqual(crud.workout_progress(workout, logs(2))["items_done"], 0)
        self.assertEqual(crud.workout_progress(workout, logs(3))["items_done"], 1)
        self.assertEqual(crud.workout_progress(workout, logs(5))["items_done"], 1)


if __name__ == "__main__":
    unittest.main()
