"""Sentence vectors behind an interface, for search and for spotting repeated takes."""

import functools
from typing import Any, Protocol

import numpy as np

SIZE = 384


class Embedder(Protocol):
    @property
    def version(self) -> str: ...

    def embed(self, texts: list[str]) -> np.ndarray:
        """One unit-length row of SIZE numbers per text."""
        ...


class MiniLmEmbedder:
    """all-MiniLM-L6-v2 on the CPU. Trained on English; other languages match less well."""

    REPO = "Qdrant/all-MiniLM-L6-v2-onnx"
    version = "all-MiniLM-L6-v2:1"

    def embed(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, SIZE), dtype=np.float32)
        tokenizer, session = _load(self.REPO)
        names = {i.name for i in session.get_inputs()}
        rows = []
        for start in range(0, len(texts), 32):
            batch = tokenizer.encode_batch([t or " " for t in texts[start : start + 32]])
            ids = np.array([e.ids for e in batch], dtype=np.int64)
            mask = np.array([e.attention_mask for e in batch], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
            hidden = session.run(None, {k: v for k, v in feed.items() if k in names})[0]
            weights = mask[..., None].astype(np.float32)
            rows.append((hidden * weights).sum(axis=1) / weights.sum(axis=1))
        vectors = np.concatenate(rows)
        result: np.ndarray = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)
        return result


@functools.lru_cache(maxsize=1)
def _load(repo: str) -> tuple[Any, Any]:
    import onnxruntime
    from huggingface_hub import hf_hub_download
    from tokenizers import Tokenizer

    try:
        words, model = (hf_hub_download(repo, name) for name in ("tokenizer.json", "model.onnx"))
    except Exception as exc:  # every kind of network failure ends here
        raise RuntimeError(
            "the search model could not be downloaded; check the internet connection and try again"
        ) from exc
    tokenizer = Tokenizer.from_file(words)
    tokenizer.enable_truncation(256)
    tokenizer.enable_padding()
    session = onnxruntime.InferenceSession(model, providers=["CPUExecutionProvider"])
    return tokenizer, session
