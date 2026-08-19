import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app import Message, RunRequest, bounded_messages, execute_run, should_use_wikipedia, trajectory_calls, wikipedia_search


class AgentTests(unittest.TestCase):
    def test_bounds_context(self):
        messages = [Message(role="user", text=str(index) * 2_000) for index in range(20)]
        bounded = bounded_messages(messages)
        self.assertLessEqual(len(bounded), 12)
        self.assertLessEqual(sum(len(message.text) for message in bounded), 12_000)
        self.assertTrue(bounded[-1].text.startswith("19"))

    @patch("app.propagate_attributes", return_value=__import__("contextlib").nullcontext())
    @patch("app.get_client")
    @patch("app.dspy.context", return_value=__import__("contextlib").nullcontext())
    def test_executes_program_with_selected_model(self, _context, client, _attributes):
        observation = client.return_value.start_as_current_observation.return_value.__enter__.return_value
        program = lambda **_kwargs: SimpleNamespace(
            answer="A sourced answer",
            trajectory={"tool_name_0": "wikipedia_search", "tool_args_0": {"query": "example"}},
        )
        request = RunRequest(
            conversation_id="conversation-1",
            model="anthropic/claude-opus-5",
            messages=[Message(role="user", text="Who is Ada?")],
        )

        response = execute_run(request, program=program, lm_factory=lambda _model: object())

        self.assertEqual(response.answer, "A sourced answer")
        self.assertEqual(response.tool_calls[0].name, "wikipedia_search")
        observation.update.assert_called_once()

    def test_routes_only_reference_questions_to_wikipedia(self):
        self.assertTrue(should_use_wikipedia("Compare this with Wikipedia"))
        self.assertTrue(should_use_wikipedia("Who was Ada Lovelace?"))
        self.assertFalse(should_use_wikipedia("Rewrite this paragraph"))

    @patch("app.get_client")
    @patch("app.wikipedia.page")
    @patch("app.wikipedia.search", return_value=["Ada Lovelace"])
    def test_uses_wikipedia_package_for_compact_results(self, search, page, client):
        page.return_value = SimpleNamespace(
            title="Ada Lovelace",
            url="https://en.wikipedia.org/wiki/Ada_Lovelace",
            summary="A" * 1_300,
        )

        result = json.loads(wikipedia_search("Ada Lovelace"))

        search.assert_called_once_with("Ada Lovelace", results=3)
        page.assert_called_once_with("Ada Lovelace", auto_suggest=False, preload=False)
        self.assertEqual(len(result["results"][0]["extract"]), 1_200)
        client.return_value.start_as_current_observation.assert_called_once()

    def test_trajectory_ignores_finish(self):
        calls = trajectory_calls({"tool_name_0": "wikipedia_search", "tool_args_0": {"query": "Ada"}, "tool_name_1": "finish"})
        self.assertEqual([call.name for call in calls], ["wikipedia_search"])


if __name__ == "__main__":
    unittest.main()
