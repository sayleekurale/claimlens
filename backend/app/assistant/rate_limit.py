"""Rate limits for the policy assistant, stored in Postgres so they hold across restarts and
across instances.

Two limits apply to every question that would reach the model provider:

* per user: at most `per_user` questions in any rolling `window`;
* global: at most `daily` questions per UTC day across all users, because accounts are free to
  create and the provider quota is shared.

`reserve` checks both and records the question in one transaction that holds a transaction-level
advisory lock, so concurrent requests are counted one at a time and cannot all slip under a limit.
The caller commits straight away, which records the question and releases the lock before any
provider call.
"""

import math
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import AssistantRequest

# Arbitrary, fixed key for pg_advisory_xact_lock. Every reserve() takes the same lock.
ADVISORY_LOCK_KEY = 7_425_310_918_266_001
# Rows older than this are deleted on writes. Must exceed both windows: one UTC day for the
# global count, and the per-user window, which settings cap at one day.
RETENTION = timedelta(days=2)


@dataclass(frozen=True)
class Limits:
    per_user: int
    window: timedelta
    daily: int

    @classmethod
    def from_settings(cls, settings: Settings) -> "Limits":
        return cls(
            per_user=settings.assistant_user_limit,
            window=timedelta(seconds=settings.assistant_user_window_seconds),
            daily=settings.assistant_daily_limit,
        )


@dataclass(frozen=True)
class Decision:
    allowed: bool
    # Whole seconds until a retry can succeed (when not allowed).
    retry_after: int | None = None
    # "user" or "global": which limit decided the wait. For logs only, never sent to clients.
    scope: str | None = None


def request_time() -> datetime:
    """FastAPI dependency for "now", so tests can control the clock."""
    return datetime.now(UTC)


def _start_of_utc_day(moment: datetime) -> datetime:
    return moment.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def reserve(session: Session, *, user_id: int, now: datetime, limits: Limits) -> Decision:
    """Record a question for `user_id` if both limits allow it. Does not commit.

    On a refusal nothing is written; the caller should roll back to release the lock.
    """
    session.execute(select(func.pg_advisory_xact_lock(ADVISORY_LOCK_KEY)))

    waits: list[tuple[timedelta, str]] = []
    user_times = session.scalars(
        select(AssistantRequest.created_at)
        .where(
            AssistantRequest.user_id == user_id,
            AssistantRequest.created_at > now - limits.window,
        )
        .order_by(AssistantRequest.created_at)
    ).all()
    if len(user_times) >= limits.per_user:
        # Enough of the oldest questions must leave the window to get back under the limit.
        frees_at = user_times[len(user_times) - limits.per_user] + limits.window
        waits.append((frees_at - now, "user"))

    day_start = _start_of_utc_day(now)
    today = session.scalar(select(func.count()).where(AssistantRequest.created_at >= day_start))
    if (today or 0) >= limits.daily:
        waits.append((day_start + timedelta(days=1) - now, "global"))

    if waits:
        wait, scope = max(waits)
        return Decision(False, retry_after=max(1, math.ceil(wait.total_seconds())), scope=scope)

    session.add(AssistantRequest(user_id=user_id, created_at=now))
    session.execute(delete(AssistantRequest).where(AssistantRequest.created_at < now - RETENTION))
    session.flush()
    return Decision(True)
