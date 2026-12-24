"""Speech to text behind an interface, so the provider is a config choice."""

import functools
from collections.abc import Callable
from typing import Protocol

import numpy as np
from pydantic import BaseModel


class Word(BaseModel):
    start: float  # seconds on the source timeline
    end: float
    text: str
    confidence: float


class Transcript(BaseModel):
    language: str
    words: list[Word]


class Transcriber(Protocol):
    @property
    def version(self) -> str:
        """Changes whenever output could change; used as the cache key."""
        ...

    def transcribe(
        self, mono_16k: np.ndarray, on_progress: Callable[[float], None] | None = None
    ) -> Transcript: ...


class WhisperTranscriber:
    """Local faster-whisper. No audio leaves the machine."""

    def __init__(self, model: str, device: str, compute_type: str, threads: int):
        self._model, self._device, self._compute = model, device, compute_type
        self._threads = threads

    @property
    def version(self) -> str:
        return f"faster-whisper:{self._model}:{self._compute}:1"

    def transcribe(
        self, mono_16k: np.ndarray, on_progress: Callable[[float], None] | None = None
    ) -> Transcript:
        pipeline = _load(self._model, self._device, self._compute, self._threads)
        segments, info = pipeline.transcribe(mono_16k, batch_size=8, word_timestamps=True)
        words: list[Word] = []
        for segment in segments:
            for w in segment.words or []:
                words.append(
                    Word(
                        start=round(float(w.start), 3),
                        end=round(float(w.end), 3),
                        text=w.word.strip(),
                        confidence=round(float(w.probability), 3),
                    )
                )
            if on_progress:
                on_progress(float(segment.end))
        words.sort(key=lambda w: w.start)
        return Transcript(language=info.language, words=words)


@functools.lru_cache(maxsize=1)
def _load(model: str, device: str, compute: str, threads: int):  # type: ignore[no-untyped-def]
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    return BatchedInferencePipeline(
        WhisperModel(model, device=device, compute_type=compute, cpu_threads=threads)
    )


def make_transcriber(
    provider: str, model: str, device: str, compute_type: str, threads: int
) -> Transcriber:
    if provider == "faster-whisper":
        return WhisperTranscriber(model, device, compute_type, threads)
    raise ValueError(f"unknown transcriber {provider!r}")
