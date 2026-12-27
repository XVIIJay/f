"""Durable orchestration. If a worker dies, another continues from the last finished step."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError, ApplicationError

with workflow.unsafe.imports_passed_through():
    from . import activities as act
    from .types import (
        GENERAL_QUEUE,
        RENDER_QUEUE,
        SPEECH_QUEUE,
        EditRequest,
        JobRef,
        NewAsset,
        PlanRequest,
        ReframeRequest,
        RenderRequest,
        RenderTask,
        ShortRequest,
        TrackRequest,
    )

RETRY = RetryPolicy(maximum_attempts=3, initial_interval=timedelta(seconds=2))


async def _step(fn: Callable[..., Any], *args: Any, queue: str = GENERAL_QUEUE) -> Any:
    return await workflow.execute_activity(
        fn,
        args=args,
        task_queue=queue,
        start_to_close_timeout=timedelta(hours=6),
        heartbeat_timeout=timedelta(seconds=60),
        retry_policy=RETRY,
    )


async def _quick(fn: Callable[..., Any], *args: Any) -> Any:
    """Database-only steps."""
    return await workflow.execute_activity(
        fn,
        args=args,
        task_queue=GENERAL_QUEUE,
        start_to_close_timeout=timedelta(seconds=30),
        retry_policy=RetryPolicy(maximum_attempts=10),
    )


async def _listen(ref: JobRef) -> None:
    """Does nothing when it is done already. After an update or a change of speech model, older
    projects catch up here, with their next edit."""
    await _step(act.analyse_audio, ref)
    await _step(act.transcribe, ref, queue=SPEECH_QUEUE)


async def _tracked(ref: JobRef, body: Awaitable[None]) -> None:
    """Record the outcome, so the user always sees either a result or a reason."""
    try:
        await body
    except ActivityError as exc:
        cause = exc.cause
        if isinstance(cause, ApplicationError) and cause.message:
            message = cause.message
        else:
            message = f"{exc.activity_type} did not finish"
        await _quick(act.finish_job, ref, message)
        raise ApplicationError(message, non_retryable=True) from exc
    await _quick(act.finish_job, ref, None)


@workflow.defn
class IngestWorkflow:
    @workflow.run
    async def run(self, ref: JobRef) -> None:
        await _tracked(ref, self._ingest(ref))

    async def _ingest(self, ref: JobRef) -> None:
        await _step(act.check_upload, ref)
        await _step(act.probe_source, ref)
        await _step(act.extract_audio, ref)
        # Editing needs only the transcript, so it does not wait for the proxy.
        await asyncio.gather(self._transcribe(ref), _step(act.make_proxy, ref))

    async def _transcribe(self, ref: JobRef) -> None:
        await _listen(ref)
        await _quick(act.mark_ready, ref)


@workflow.defn
class EditWorkflow:
    """Decide the cuts and render them, or render an EDL that already exists."""

    @workflow.run
    async def run(
        self,
        ref: JobRef,
        request: EditRequest | None,
        edl_id: str | None,
        output: RenderRequest | None = None,
    ) -> None:
        await _tracked(ref, self._edit(ref, request, edl_id, output or RenderRequest()))

    async def _edit(
        self, ref: JobRef, request: EditRequest | None, edl_id: str | None, output: RenderRequest
    ) -> None:
        if edl_id is None:
            request = request or EditRequest()
            await _listen(ref)
            edl_id = await _step(act.build_edl, ref, request)
            if not request.render:
                return
        tasks: list[RenderTask] = await _quick(act.plan_render, ref, edl_id, output)
        await _quick(act.report_progress, ref, "video", 0.0)
        # The sound is the same for every shape, but each file gets its own copy.
        await asyncio.gather(
            self._video(ref, tasks), *(_step(act.render_audio, ref, t) for t in tasks)
        )
        for task in tasks:
            await _step(act.finish_render, ref, task)

    async def _video(self, ref: JobRef, tasks: list[RenderTask]) -> None:
        pending = [
            asyncio.ensure_future(_step(act.render_chunk, ref, task, i, queue=RENDER_QUEUE))
            for task in tasks
            for i in range(task.chunks)
        ]
        for done, finished in enumerate(workflow.as_completed(pending), start=1):
            await finished
            await _quick(act.report_progress, ref, "video", done / len(pending))


@workflow.defn
class ExportWorkflow:
    """Write a project for other editors."""

    @workflow.run
    async def run(self, ref: JobRef, edl_id: str, media: bool) -> None:
        await _tracked(ref, _step(act.export_project, ref, edl_id, media))


async def _preview(ref: JobRef) -> None:
    """A request can arrive while the preview copy is still being made."""
    while not await _quick(act.preview_made, ref):
        await workflow.sleep(3)


async def _understood(ref: JobRef) -> None:
    await _listen(ref)
    await _preview(ref)
    await _step(act.watch, ref)
    await _step(act.understand, ref)


@workflow.defn
class PlanWorkflow:
    """Understand the footage, then plan. The first plan of a file does most of the work."""

    @workflow.run
    async def run(self, ref: JobRef, request: PlanRequest) -> None:
        await _tracked(ref, self._plan(ref, request))

    async def _plan(self, ref: JobRef, request: PlanRequest) -> None:
        await _understood(ref)
        await _step(act.make_plan, ref, request)


@workflow.defn
class ReframeWorkflow:
    @workflow.run
    async def run(self, ref: JobRef, request: ReframeRequest) -> None:
        await _tracked(ref, self._reframe(ref, request))

    async def _reframe(self, ref: JobRef, request: ReframeRequest) -> None:
        await _listen(ref)
        await _preview(ref)
        await _step(act.reframe, ref, request)


@workflow.defn
class ShortsWorkflow:
    """Find parts that could be Shorts, or make one of those that were found."""

    @workflow.run
    async def run(self, ref: JobRef, longest: float, one: ShortRequest | None) -> None:
        await _tracked(ref, self._shorts(ref, longest, one))

    async def _shorts(self, ref: JobRef, longest: float, one: ShortRequest | None) -> None:
        await _understood(ref)
        if one:
            await _step(act.make_short, ref, one)
        else:
            await _step(act.find_shorts, ref, longest)


@workflow.defn
class NoteWorkflow:
    @workflow.run
    async def run(self, key: str) -> str:
        return await workflow.execute_activity(
            act.note_to_text,
            key,
            task_queue=SPEECH_QUEUE,
            start_to_close_timeout=timedelta(minutes=2),
            heartbeat_timeout=timedelta(seconds=60),
            retry_policy=RetryPolicy(maximum_attempts=1),
        )


async def _once(fn: Callable[..., Any], arg: Any) -> Any:
    """Somebody is waiting for this one, so it fails with a reason instead of trying for long."""
    return await workflow.execute_activity(
        fn,
        arg,
        task_queue=GENERAL_QUEUE,
        start_to_close_timeout=timedelta(minutes=4),
        heartbeat_timeout=timedelta(seconds=60),
        retry_policy=RetryPolicy(maximum_attempts=2),
    )


@workflow.defn
class AssetWorkflow:
    @workflow.run
    async def run(self, asset: NewAsset) -> None:
        await _once(act.add_asset, asset)


@workflow.defn
class TrackWorkflow:
    @workflow.run
    async def run(self, request: TrackRequest) -> dict[str, Any]:
        found: dict[str, Any] = await _once(act.track_point, request)
        return found


WORKFLOWS = [
    IngestWorkflow,
    EditWorkflow,
    PlanWorkflow,
    ReframeWorkflow,
    ShortsWorkflow,
    ExportWorkflow,
    NoteWorkflow,
    AssetWorkflow,
    TrackWorkflow,
]
