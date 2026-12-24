"""Language models behind one interface. A model only ever fills in a form (a Pydantic schema).

It has no access to the network, the storage or the edit itself, so text inside footage cannot
make it do anything beyond giving a bad answer, and answers are checked by code.
"""

import base64
import json
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ValidationError

Effort = Literal["low", "medium", "high"]


class ModelError(Exception):
    """The model could not be used. The message is written for the person editing."""


class BadAnswer(Exception):
    """The model answered, but not with a valid form. It may try again."""

    def __init__(self, answer: str, problems: list[str]):
        super().__init__("; ".join(problems))
        self.answer, self.problems = answer, problems


@dataclass
class Budget:
    """Limits for one edit. Checked before every request."""

    max_usd: float
    max_tokens: int
    deadline: float  # time.monotonic()
    usd: float = 0.0
    input_tokens: int = 0
    cached_tokens: int = 0
    output_tokens: int = 0
    requests: int = 0

    def check(self, upcoming_tokens: int, usd_per_token: float) -> None:
        if time.monotonic() > self.deadline:
            raise ModelError("the planning model took longer than the time limit")
        used = self.input_tokens + self.cached_tokens + self.output_tokens
        if used + upcoming_tokens > self.max_tokens:
            raise ModelError("this edit reached its limit of model tokens")
        if self.usd + upcoming_tokens * usd_per_token > self.max_usd:
            raise ModelError("this edit reached its limit of model cost")

    def left(self) -> float:
        return max(1.0, self.deadline - time.monotonic())

    def usage(self) -> dict[str, Any]:
        return {
            "requests": self.requests,
            "inputTokens": self.input_tokens,
            "cachedTokens": self.cached_tokens,
            "outputTokens": self.output_tokens,
            "usd": round(self.usd, 5),
        }


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    schema: type[BaseModel]
    # Returns text and JPEG pictures.
    run: Callable[[Any], tuple[str, list[bytes]]]


@dataclass
class Prompt:
    system: str
    footage: str  # shared by every request about the same footage, so it can be cached
    task: str
    failed: list[BadAnswer] = field(default_factory=list)


class LanguageModel(Protocol):
    name: str

    def ask[T: BaseModel](
        self,
        prompt: Prompt,
        schema: type[T],
        budget: Budget,
        effort: Effort = "medium",
        tools: Sequence[Tool] = (),
    ) -> T: ...


def complaint(problems: list[str]) -> str:
    lines = "\n".join(f"- {p}" for p in problems[:20])
    return f"That answer cannot be used:\n{lines}\nGive the complete corrected answer."


def problems_of(exc: ValidationError) -> list[str]:
    return [f"{'.'.join(map(str, e['loc'])) or 'answer'}: {e['msg']}" for e in exc.errors()]


def parse[T: BaseModel](text: str, schema: type[T]) -> T:
    try:
        return schema.model_validate_json(text)
    except ValidationError as exc:
        raise BadAnswer(text[:20_000], problems_of(exc)) from exc


# --- Claude ---------------------------------------------------------------------------------

# US dollars per million tokens: input, cache write, cache read, output.
PRICES = {
    "claude-opus-5-6": (4.0, 5.0, 0.2, 20.0),
    "claude-sonnet-5-6": (2.0, 2.5, 0.1, 10.0),
}
UNKNOWN_PRICE = (10.0, 12.5, 1.0, 50.0)  # rather too high than too low
MAX_OUTPUT = 32_000
MAX_TOOL_ROUNDS = 6


class ClaudeModel:
    def __init__(self, model: str, client: Any | None = None):
        import anthropic

        self.name = model
        self._api = anthropic
        self._client = client or anthropic.Anthropic()

    def ask[T: BaseModel](
        self,
        prompt: Prompt,
        schema: type[T],
        budget: Budget,
        effort: Effort = "medium",
        tools: Sequence[Tool] = (),
    ) -> T:
        shared = {
            "type": "text",
            "text": prompt.footage,
            "cache_control": {"type": "ephemeral"},
        }
        task = {"type": "text", "text": prompt.task}
        messages: list[dict[str, Any]] = [{"role": "user", "content": [shared, task]}]
        for bad in prompt.failed:
            messages.append({"role": "assistant", "content": bad.answer or "(no answer)"})
            messages.append({"role": "user", "content": complaint(bad.problems)})
        by_name = {t.name: t for t in tools}
        for _ in range(MAX_TOOL_ROUNDS):
            reply = self._send(prompt.system, messages, schema, budget, effort, tools)
            if reply.stop_reason != "tool_use":
                break
            messages.append({"role": "assistant", "content": reply.content})
            results = [_run(by_name, b) for b in reply.content if b.type == "tool_use"]
            messages.append({"role": "user", "content": results})
        text = "".join(b.text for b in reply.content if b.type == "text")
        if reply.stop_reason == "refusal":
            raise ModelError("the planning model declined this request")
        if reply.stop_reason != "end_turn":
            raise BadAnswer("", [f"the answer was not finished ({reply.stop_reason})"])
        return parse(text, schema)

    def _send(
        self,
        system: str,
        messages: list[dict[str, Any]],
        schema: type[BaseModel],
        budget: Budget,
        effort: Effort,
        tools: Sequence[Tool],
    ) -> Any:
        api = self._api
        price = PRICES.get(self.name, UNKNOWN_PRICE)
        budget.check(_size(messages) // 3 + 2000, price[1] / 1e6)
        extra: dict[str, Any] = {}
        if tools:
            extra["tools"] = [
                {
                    "name": t.name,
                    "description": t.description,
                    "input_schema": api.transform_schema(t.schema),
                    "strict": True,
                }
                for t in tools
            ]
        try:
            with self._client.beta.messages.stream(
                model=self.name,
                max_tokens=MAX_OUTPUT,
                system=system,
                messages=messages,  # type: ignore[arg-type]
                output_config={
                    "effort": effort,
                    "format": {"type": "json_schema", "schema": api.transform_schema(schema)},
                },
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                timeout=budget.left(),
                **extra,
            ) as stream:
                reply = stream.get_final_message()
        except (api.AuthenticationError, api.PermissionDeniedError) as exc:
            raise ModelError("the planning model refused the API key") from exc
        except api.RateLimitError as exc:
            raise ModelError("the planning model is busy (rate limit)") from exc
        except api.APIStatusError as exc:
            raise ModelError(f"the planning model failed (HTTP {exc.status_code})") from exc
        except api.APIConnectionError as exc:
            raise ModelError("the planning model could not be reached") from exc
        used = reply.usage
        written, read = used.cache_creation_input_tokens or 0, used.cache_read_input_tokens or 0
        paid = PRICES.get(reply.model, UNKNOWN_PRICE if reply.model != self.name else price)
        budget.requests += 1
        budget.input_tokens += used.input_tokens + written
        budget.cached_tokens += read
        budget.output_tokens += used.output_tokens
        counts = (used.input_tokens, written, read, used.output_tokens)
        budget.usd += sum(n * p for n, p in zip(counts, paid, strict=True)) / 1e6
        return reply


def _size(messages: list[dict[str, Any]]) -> int:
    """Characters of text; pictures count as a fixed amount."""
    total = 0
    for m in messages:
        content = m["content"]
        if isinstance(content, str):
            total += len(content)
            continue
        for block in content:
            if isinstance(block, dict) and block["type"] == "text":
                total += len(block["text"])
            else:
                total += 2000
    return total


def _run(tools: dict[str, Tool], block: Any) -> dict[str, Any]:
    result: dict[str, Any] = {"type": "tool_result", "tool_use_id": block.id}
    tool = tools.get(block.name)
    if tool is None:
        return result | {"content": f"There is no tool {block.name}.", "is_error": True}
    try:
        text, pictures = tool.run(tool.schema.model_validate(block.input))
    except ValidationError as exc:
        return result | {"content": "; ".join(problems_of(exc)), "is_error": True}
    except ValueError as exc:
        return result | {"content": str(exc), "is_error": True}
    content: list[dict[str, Any]] = [{"type": "text", "text": text}]
    for jpeg in pictures:
        data = base64.b64encode(jpeg).decode()
        source = {"type": "base64", "media_type": "image/jpeg", "data": data}
        content.append({"type": "image", "source": source})
    return result | {"content": content}


# --- a model on your own machine -------------------------------------------------------------


def without(form: Any, rule: str) -> Any:
    """The form without one kind of rule. A field may have the same name as a rule."""
    if isinstance(form, dict):
        return {
            k: {name: without(x, rule) for name, x in v.items()}
            if k == "properties"
            else without(v, rule)
            for k, v in form.items()
            if k != rule
        }
    return [without(v, rule) for v in form] if isinstance(form, list) else form


class LocalModel:
    """Any server that speaks the common chat-completions protocol, such as llama.cpp or vLLM.

    Nothing leaves your network. It gets no tools: small models use them badly.
    """

    def __init__(self, url: str, model: str):
        self.name = f"local:{model}"
        self._url, self._model = url.rstrip("/"), model

    def ask[T: BaseModel](
        self,
        prompt: Prompt,
        schema: type[T],
        budget: Budget,
        effort: Effort = "medium",
        tools: Sequence[Tool] = (),
    ) -> T:
        import httpx

        # llama.cpp cannot turn long text limits into a grammar. `parse` still checks them.
        form = without(schema.model_json_schema(by_alias=True), "maxLength")
        # Servers hold the answer to the form, but do not show the model its explanations.
        explained = json.dumps(without(form, "title"), separators=(",", ":"))
        messages = [
            {
                "role": "system",
                "content": f"{prompt.system}\n\nAnswer with this form:\n{explained}",
            },
            {"role": "user", "content": f"{prompt.footage}\n\n{prompt.task}"},
        ]
        for bad in prompt.failed:
            messages.append({"role": "assistant", "content": bad.answer or "(no answer)"})
            messages.append({"role": "user", "content": complaint(bad.problems)})
        budget.check(sum(len(m["content"]) for m in messages) // 4, 0)
        body = {
            "model": self._model,
            "messages": messages,
            "temperature": 0,
            "max_tokens": 6000,
            "response_format": {
                "type": "json_schema",
                "schema": form,  # llama.cpp
                "json_schema": {"name": "answer", "schema": form, "strict": True},
            },
        }
        try:
            reply = httpx.post(
                f"{self._url}/chat/completions", json=body, timeout=budget.left(), trust_env=False
            )
            reply.raise_for_status()
            data = reply.json()
            choice = data["choices"][0]
            text = choice["message"]["content"] or ""
        except (httpx.HTTPError, json.JSONDecodeError, KeyError, IndexError) as exc:
            raise ModelError(f"the local planning model failed ({type(exc).__name__})") from exc
        used = data.get("usage") or {}
        budget.requests += 1
        budget.input_tokens += used.get("prompt_tokens", 0)
        budget.output_tokens += used.get("completion_tokens", 0)
        if choice.get("finish_reason") == "length":
            raise BadAnswer("", ["the answer was too long; keep it short"])
        return parse(text, schema)
