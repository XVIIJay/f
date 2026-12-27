"""What goes over the wire. The servers here are fakes; no real model is called."""

import json
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from typing import Any

import anthropic
import pytest
from pydantic import BaseModel, Field

from offcut.brain.director import Draft, Labels
from offcut.brain.llm import BadAnswer, Budget, ClaudeModel, LocalModel, ModelError, Prompt, Tool

MODEL = "claude-opus-5-6"


class Form(BaseModel):
    word: str = Field(max_length=300)


class Query(BaseModel):
    q: str


@pytest.fixture
def server() -> Any:
    """Answers requests with the queued replies and keeps the request bodies."""
    replies: list[tuple[int, Any]] = []
    seen: list[dict[str, Any]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            body = json.loads(self.rfile.read(int(self.headers["content-length"])))
            seen.append({"path": self.path, "headers": dict(self.headers), **body})
            status, reply = replies.pop(0)
            data = reply if isinstance(reply, bytes) else json.dumps(reply).encode()
            self.send_response(status)
            kind = "text/event-stream" if isinstance(reply, bytes) else "application/json"
            self.send_header("content-type", kind)
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *_: Any) -> None: ...

    http = HTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=http.serve_forever, daemon=True).start()
    http.replies, http.seen = replies, seen  # type: ignore[attr-defined]
    http.url = f"http://127.0.0.1:{http.server_port}"  # type: ignore[attr-defined]
    yield http
    http.shutdown()


def stream(*blocks: dict[str, Any], stop: str = "end_turn") -> bytes:
    """A reply as server-sent events."""
    usage = {"input_tokens": 100, "output_tokens": 1, "cache_creation_input_tokens": 1000,
             "cache_read_input_tokens": 5000}  # fmt: skip
    message = {"id": "m", "type": "message", "role": "assistant", "model": MODEL, "content": [],
               "stop_reason": None, "stop_sequence": None, "usage": usage}  # fmt: skip
    events: list[dict[str, Any]] = [{"type": "message_start", "message": message}]
    for i, b in enumerate(blocks):
        if b["type"] == "text":
            start, delta = {"type": "text", "text": ""}, {"type": "text_delta", "text": b["text"]}
        else:
            start = {**b, "input": {}}
            delta = {"type": "input_json_delta", "partial_json": json.dumps(b["input"])}
        events += [
            {"type": "content_block_start", "index": i, "content_block": start},
            {"type": "content_block_delta", "index": i, "delta": delta},
            {"type": "content_block_stop", "index": i},
        ]
    end = {"stop_reason": stop, "stop_sequence": None}
    events += [
        {"type": "message_delta", "delta": end, "usage": {"output_tokens": 200}},
        {"type": "message_stop"},
    ]
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


def claude(server: Any) -> ClaudeModel:
    client = anthropic.Anthropic(api_key="not-a-real-key", base_url=server.url, max_retries=0)
    return ClaudeModel(MODEL, client)


def budget(usd: float = 1) -> Budget:
    return Budget(usd, 1_000_000, time.monotonic() + 30)


def text(value: str) -> dict[str, Any]:
    return {"type": "text", "text": value}


def test_claude_request_and_cost(server: Any) -> None:
    server.replies.append((200, stream(text('{"word": "hi"}'))))
    b = budget()
    assert claude(server).ask(Prompt("sys", "FOOTAGE", "TASK"), Form, b, "low").word == "hi"
    [sent] = server.seen
    first, second = sent["messages"][0]["content"]
    assert first == {"type": "text", "text": "FOOTAGE", "cache_control": {"type": "ephemeral"}}
    assert second["text"] == "TASK" and sent["system"] == "sys"
    assert sent["output_config"]["effort"] == "low" and sent["fallbacks"] == "default"
    assert sent["output_config"]["format"]["schema"]["additionalProperties"] is False
    assert not {"temperature", "thinking", "tool_choice"} & sent.keys()
    # 100 x $4 + 1000 x $5 + 5000 x $0.20 + 200 x $20, per million
    assert b.usd == pytest.approx((400 + 5000 + 1000 + 4000) / 1e6)


def test_claude_uses_tools_and_reports_their_errors(server: Any) -> None:
    def run(q: Query) -> tuple[str, list[bytes]]:
        if q.q == "bad":
            raise ValueError("moments [9] do not exist")
        return "found", [b"\xff\xd8jpeg"]

    calls = [
        {"type": "tool_use", "id": f"t{i}", "name": n, "input": {"q": q}}
        for i, (n, q) in enumerate([("find", "good"), ("find", "bad"), ("other", "x")])
    ]
    server.replies += [
        (200, stream(*calls, stop="tool_use")),
        (200, stream(text('{"word": "done"}'))),
    ]
    tools = [Tool("find", "d", Query, run)]
    assert claude(server).ask(Prompt("s", "f", "t"), Form, budget(), tools=tools).word == "done"
    results = server.seen[1]["messages"][-1]["content"]
    assert [r.get("is_error", False) for r in results] == [False, True, True]
    assert results[0]["content"][1]["source"]["media_type"] == "image/jpeg"
    assert "do not exist" in results[1]["content"]


def test_claude_correction_repeats_the_answer_and_the_problems(server: Any) -> None:
    server.replies.append((200, stream(text('{"word": "ok"}'))))
    claude(server).ask(
        Prompt("s", "f", "t", [BadAnswer("OLD", ["word: too long"])]), Form, budget()
    )
    _, answer, correction = server.seen[0]["messages"]
    assert answer["content"] == "OLD" and "- word: too long" in correction["content"]


def failed(status: int, kind: str) -> tuple[int, Any]:
    return status, {"type": "error", "error": {"type": kind, "message": "x"}}


@pytest.mark.parametrize(
    ("reply", "error", "message"),
    [
        ((200, stream(text("{"), stop="max_tokens")), BadAnswer, "max_tokens"),
        ((200, stream(text("{"), stop="schema_enforcement_failed")), BadAnswer, "schema"),
        ((200, stream(text('{"nope": 1}'))), BadAnswer, "word: Field required"),
        ((200, stream(stop="refusal")), ModelError, "declined"),
        (failed(401, "authentication_error"), ModelError, "API key"),
        (failed(429, "rate_limit_error"), ModelError, "busy"),
        (failed(529, "overloaded_error"), ModelError, "529"),
    ],
)  # fmt: skip
def test_claude_failures_have_a_plain_reason(
    server: Any, reply: Any, error: Any, message: str
) -> None:
    server.replies.append(reply)
    with pytest.raises(error, match=message):
        claude(server).ask(Prompt("s", "f", "t"), Form, budget())


def test_claude_unreachable_and_over_budget(server: Any) -> None:
    gone = anthropic.Anthropic(api_key="x", base_url="http://127.0.0.1:9", max_retries=0)
    with pytest.raises(ModelError, match="could not be reached"):
        ClaudeModel(MODEL, gone).ask(Prompt("s", "f", "t"), Form, budget())
    with pytest.raises(ModelError, match="cost"):
        claude(server).ask(Prompt("s", "f" * 900_000, "t"), Form, budget(0.5))
    assert server.seen == []


@pytest.mark.parametrize("schema", [Draft, Labels])
def test_the_real_forms_fit_the_rules_for_structured_output(schema: Any) -> None:
    form = anthropic.transform_schema(schema)

    def walk(node: Any, visit: Callable[[dict[str, Any]], None]) -> None:
        if isinstance(node, dict):
            visit(node)
            for v in node.values():
                walk(v, visit)
        elif isinstance(node, list):
            for v in node:
                walk(v, visit)

    def check(node: dict[str, Any]) -> None:
        if node.get("type") == "object" and "properties" in node:
            assert node["additionalProperties"] is False
        assert not {"minimum", "maximum", "maxLength", "maxItems", "nullable"} & node.keys()

    walk(form, check)
    assert "notPossible" in json.dumps(form) or schema is Labels


def test_local_model(server: Any) -> None:
    def reply(content: str, finish: str = "stop") -> tuple[int, Any]:
        usage = {"prompt_tokens": 7, "completion_tokens": 3}
        return 200, {
            "choices": [{"message": {"content": content}, "finish_reason": finish}],
            "usage": usage,
        }

    model, b = LocalModel(f"{server.url}/v1", "small"), budget()
    server.replies += [reply('{"word": "hi"}'), reply("{", "length"), (500, {})]
    assert model.ask(Prompt("s", "f", "t"), Form, b).word == "hi"
    assert server.seen[0]["path"] == "/v1/chat/completions"
    # llama.cpp fails on long text limits, so they are checked here instead of there.
    assert "maxLength" not in json.dumps(server.seen[0]["response_format"])
    assert "Answer with this form" in server.seen[0]["messages"][0]["content"]
    assert (b.input_tokens, b.output_tokens, b.usd) == (7, 3, 0)
    with pytest.raises(BadAnswer, match="too long"):
        model.ask(Prompt("s", "f", "t"), Form, b)
    with pytest.raises(ModelError, match="local planning model failed"):
        model.ask(Prompt("s", "f", "t"), Form, b)
