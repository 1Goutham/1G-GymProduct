"""Scheduled work — a tiny asyncio loop instead of a scheduler library.

Runs inside the API (ENABLE_SCHEDULER=true) or standalone (`python -m app.cli scheduler`).
With several API workers each one runs the loop, but a MySQL named lock (GET_LOCK) lets only
one of them execute a job; every job is also idempotent, so a double run is harmless.
"""

import asyncio
import logging
from contextlib import contextmanager
from datetime import datetime, time, timedelta

from sqlalchemy import text

from app.config import settings
from app.db import SessionLocal, engine
from app.models.enums import ActivityKind
from app.services import assets, floor, insights, membership, notifications, reminders, simulator
from app.services.common import log

logger = logging.getLogger("aathlytx.jobs")

DAILY_AT = time(0, 5)  # gym-local
FREQUENT_EVERY = timedelta(minutes=5)


@contextmanager
def single_runner(name: str):
    """Yield True if this process got the job's lock (always True off MySQL)."""
    if engine.dialect.name != "mysql":
        yield True
        return
    with engine.connect() as conn:
        got = conn.execute(text("SELECT GET_LOCK(:n, 0)"), {"n": f"aathlytx:{name}"}).scalar() == 1
        try:
            yield got
        finally:
            if got:
                conn.execute(text("SELECT RELEASE_LOCK(:n)"), {"n": f"aathlytx:{name}"})


def run_daily() -> dict:
    """Re-derive member caches, score churn, queue reminders. Safe to run more than once a day."""
    with single_runner("daily") as mine:
        if not mine:
            return {"skipped": "another process is running it"}
        with SessionLocal.begin() as db:
            membership.refresh_member_cache(db)
            scored = insights.score_churn(db)
            queued = reminders.queue_scheduled(db)
            service_due = assets.notify_service_due(db)
            notifications.sync(db)
            if sum(queued.values()):
                log(db, ActivityKind.ai, f"Queued {queued['renewal']} renewal, {queued['dues']} dues and {queued['winback']} win-back messages")
    result = {"churn_scored": scored, "reminders_queued": queued, "service_due": service_due}
    logger.info("daily job: %s", result)
    return result


def run_frequent() -> dict:
    """Auto check-out stale presences, drain the outbox."""
    with single_runner("frequent") as mine:
        if not mine:
            return {"skipped": "another process is running it"}
        with SessionLocal.begin() as db:
            stale = floor.checkout_stale(db)
            sent = reminders.send_queued(db)
    if stale:
        floor.invalidate_snapshot()
    return {"checked_out": stale, "reminders_sent": sent}


def run_simulator() -> int:
    """One floor-simulator step, when it is switched on."""
    if not simulator.enabled():
        return 0
    with single_runner("simulator") as mine:
        if not mine:
            return 0
        with SessionLocal.begin() as db:
            n = simulator.tick(db)
    if n:
        floor.invalidate_snapshot()
    return n


def _next_daily(now: datetime) -> datetime:
    at = datetime.combine(now.date(), DAILY_AT, tzinfo=now.tzinfo)
    return at if at > now else at + timedelta(days=1)


async def loop(stop: asyncio.Event) -> None:
    now = datetime.now(settings.tz)
    next_daily, next_frequent = _next_daily(now), now + timedelta(seconds=30)
    next_sim = now
    logger.info("scheduler: daily at %s %s, frequent every %s", DAILY_AT, settings.time_zone, FREQUENT_EVERY)
    while not stop.is_set():
        now = datetime.now(settings.tz)
        for due, name, job in ((next_frequent, "frequent", run_frequent), (next_daily, "daily", run_daily)):
            if now >= due:
                try:
                    await asyncio.to_thread(job)
                except Exception:  # keep the loop alive; the next tick retries
                    logger.exception("job %s failed", name)
        if now >= next_sim:
            next_sim = now + timedelta(seconds=simulator.TICK_SECONDS)
            try:
                await asyncio.to_thread(run_simulator)
            except Exception:
                logger.exception("simulator tick failed")
        if now >= next_frequent:
            next_frequent = now + FREQUENT_EVERY
        if now >= next_daily:
            next_daily = _next_daily(now)
        wait = max(1.0, min((next_frequent - now).total_seconds(), (next_daily - now).total_seconds(), (next_sim - now).total_seconds(), 60))
        try:
            await asyncio.wait_for(stop.wait(), timeout=wait)
        except TimeoutError:
            pass


def run_blocking() -> None:
    try:
        asyncio.run(loop(asyncio.Event()))
    except KeyboardInterrupt:
        pass
