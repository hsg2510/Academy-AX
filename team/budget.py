"""A per-role deadline, inherited by nested model and public research calls."""

import time
from contextlib import contextmanager
from contextvars import ContextVar

_role = ContextVar("ax_task_role", default=None)
TASK_SECONDS = dict(secretary=1200, product=1200, research=1200, ux=2400, engineering=3600)
_deadline = ContextVar("ax_deadline", default=None)


def remaining(limit):
    end = _deadline.get()
    if end is None:
        return limit
    seconds = end - time.monotonic()
    if seconds <= 0:
        raise TimeoutError("AX job expired")
    return min(limit, seconds)


def check_deadline():
    remaining(1)


@contextmanager
def budget(limit):
    token = _deadline.set(time.monotonic() + remaining(limit))
    try:
        yield
        remaining(limit)
    finally:
        _deadline.reset(token)


@contextmanager
def task(role):
    """One owner, one clock across turns and delegated advice."""
    owner = _role.get() or role
    token = _role.set(owner)
    try:
        with budget(TASK_SECONDS[role]):
            yield TASK_SECONDS[role]
    finally:
        _role.reset(token)


REPORT_SECONDS = 20 * 60
REPORT_PROCESS_SECONDS = REPORT_SECONDS + 30
_writing = ContextVar("ax_report_writing", default=False)


def writing_report():
    return _writing.get()


@contextmanager
def writing():
    with _report_clock():
        token = _writing.set(True)
        try:
            yield
        finally:
            _writing.reset(token)


@contextmanager
def _report_clock():
    """One report gets its own clock. Charge only non-writing work to the outer job."""
    if _role.get() not in (None, "research"):
        with budget(REPORT_PROCESS_SECONDS):
            yield
        return
    outer = _deadline.get()
    start = time.monotonic()
    if outer is not None and start >= outer:
        raise TimeoutError("AX job expired before report")
    token = _deadline.set(start + REPORT_PROCESS_SECONDS)
    try:
        yield
        remaining(REPORT_PROCESS_SECONDS)
    finally:
        elapsed = min(REPORT_PROCESS_SECONDS, max(0, time.monotonic() - start))
        _deadline.reset(token)
        if outer is not None:
            _deadline.set(outer + elapsed)
