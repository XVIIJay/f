"""Worker process. Run one with every queue locally, or separate pools in production.

Usage: python -m offcut.worker [general] [speech] [render]
"""

import asyncio
import logging
import signal
import sys
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from temporalio.client import Client
from temporalio.worker import Worker

from . import activities
from .config import settings
from .types import GENERAL_QUEUE, RENDER_QUEUE, SPEECH_QUEUE
from .workflows import WORKFLOWS


async def run(pools: list[str]) -> None:
    cfg = settings()
    client = await Client.connect(cfg.temporal_address, namespace=cfg.temporal_namespace)
    choices: dict[str, tuple[str, Sequence[Callable[..., Any]], int]] = {
        "general": (GENERAL_QUEUE, activities.GENERAL, 6),
        "speech": (SPEECH_QUEUE, activities.SPEECH, 1),
        "render": (RENDER_QUEUE, activities.RENDER, cfg.render_parallel),
    }
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, stop.set)
    workers = []
    for name in pools or list(choices):
        queue, functions, slots = choices[name]
        workers.append(
            Worker(
                client,
                task_queue=queue,
                activities=functions,
                workflows=WORKFLOWS if name == "general" else [],
                activity_executor=ThreadPoolExecutor(slots),
                max_concurrent_activities=slots,
            )
        )
    running = [asyncio.create_task(w.run()) for w in workers]
    logging.getLogger("offcut.worker").info("ready: %s", ", ".join(pools or choices))
    stopping = asyncio.create_task(stop.wait())
    # A worker that dies must take the process down, so the supervisor restarts it.
    await asyncio.wait([stopping, *running], return_when=asyncio.FIRST_COMPLETED)
    await asyncio.gather(*(w.shutdown() for w in workers if w.is_running))
    await asyncio.gather(*running)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    asyncio.run(run(sys.argv[1:]))
