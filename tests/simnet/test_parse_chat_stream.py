import unittest

from scripts.parse_chat_stream import ParseChatStreamError, parse_stream


class ParseChatStreamTests(unittest.TestCase):
    def test_valid_stream(self) -> None:
        raw = (
            "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"\"},\"finish_reason\":null}]}\n\n"
            "data: {\"choices\":[{\"delta\":{\"content\":\"hello\"},\"finish_reason\":null}]}\n\n"
            "data: {\"choices\":[{\"delta\":{\"content\":\" world\"},\"finish_reason\":null}]}\n\n"
            "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
            "data: [DONE]\n"
        )
        parsed = parse_stream(raw)
        self.assertEqual(parsed.text, "hello world")
        self.assertEqual(parsed.finish, "stop")

    def test_missing_done_frame(self) -> None:
        raw = "data: {\"choices\":[{\"delta\":{\"content\":\"text\"}}]}\n\n"
        with self.assertRaises(ParseChatStreamError) as ctx:
            parse_stream(raw)
        self.assertIn("stream missing terminal [DONE] frame", str(ctx.exception))

    def test_no_nonempty_chunk(self) -> None:
        raw = (
            "data: {\"choices\":[{\"delta\":{\"content\":\"   \"}}]}\n\n"
            "data: [DONE]\n"
        )
        with self.assertRaises(ParseChatStreamError) as ctx:
            parse_stream(raw)
        self.assertIn("stream emitted no non-empty delta.content chunks", str(ctx.exception))

    def test_invalid_json_is_reported(self) -> None:
        raw = "data: {not json}\n\n" "data: [DONE]\n"
        with self.assertRaises(ParseChatStreamError) as ctx:
            parse_stream(raw)
        self.assertIn("invalid json", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
