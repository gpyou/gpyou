#!/usr/bin/env python3
"""Helpers for parsing SSE chat completion streams."""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from typing import List


class ParseChatStreamError(ValueError):
    """Raised when the SSE stream fails validation."""


@dataclass
class ParsedStream:
    text: str
    finish: str

    def to_json(self) -> str:
        return json.dumps({"text": self.text, "finish": self.finish})


def _fail(raw_stream: str, reason: str) -> ParseChatStreamError:
    return ParseChatStreamError(
        f"{reason}\n--- offending stream ---\n{raw_stream}\n--- end stream ---"
    )


def parse_stream(raw_stream: str) -> ParsedStream:
    events: List[List[str]] = []
    current: List[str] = []

    for raw_line in raw_stream.splitlines():
        line = raw_line.rstrip("\r")
        if not line.strip():
            if current:
                events.append(current)
                current = []
            continue
        if not line.startswith("data:"):
            continue
        current.append(line[5:].lstrip())

    if current:
        events.append(current)

    if not events:
        raise _fail(raw_stream, "stream contained no data frames")

    text_parts: List[str] = []
    finish = ""
    seen_nonempty_chunk = False
    seen_done = False

    for idx, event_lines in enumerate(events):
        payload = "\n".join(event_lines)
        payload_stripped = payload.strip()
        if payload_stripped == "[DONE]":
            if idx != len(events) - 1:
                raise _fail(raw_stream, "terminal [DONE] frame must be last in stream")
            seen_done = True
            continue

        if not payload_stripped:
            continue

        try:
            data = json.loads(payload)
        except json.JSONDecodeError as exc:  # pragma: no cover - exercised in tests
            raise _fail(raw_stream, f"invalid json: {exc}") from exc

        choices = data.get("choices")
        if not isinstance(choices, list):
            continue

        for choice in choices:
            if not isinstance(choice, dict):
                continue

            delta = choice.get("delta")
            if isinstance(delta, dict):
                content = delta.get("content")
                if isinstance(content, str):
                    text_parts.append(content)
                    if content.strip():
                        seen_nonempty_chunk = True

            finish_reason = choice.get("finish_reason")
            if isinstance(finish_reason, str) and not finish:
                finish = finish_reason

    if not seen_done:
        raise _fail(raw_stream, "stream missing terminal [DONE] frame")

    if not seen_nonempty_chunk:
        raise _fail(raw_stream, "stream emitted no non-empty delta.content chunks")

    return ParsedStream(text="".join(text_parts), finish=finish)


def main() -> int:
    raw_stream = sys.stdin.read()
    try:
        parsed = parse_stream(raw_stream)
    except ParseChatStreamError as exc:
        message, offending = str(exc).split("\n", 1)
        print(message, file=sys.stderr)
        print(offending, file=sys.stderr)
        return 1
    print(parsed.to_json())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
