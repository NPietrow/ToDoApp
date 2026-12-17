from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Body, Request, Response
from pydantic import BaseModel, Field

from ..models import TaskChanges, TaskType

router = APIRouter(prefix="/api")


class NewTask(BaseModel):
    title: str
    project_id: str | None = None  # null / absent = Unsorted
    task_type: TaskType = TaskType.GENERAL


class DoneBody(BaseModel):
    done: bool


class MoveBody(BaseModel):
    project_id: str | None = None
    task_type: TaskType
    index: int = 0


class BulkItem(BaseModel):
    id: str
    changes: dict


class BulkUpdateBody(BaseModel):
    items: list[BulkItem] = Field(min_length=1, max_length=1000)


class BulkIdsBody(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=1000)


class BulkDoneBody(BulkIdsBody):
    done: bool


def _reject_repeats(ids: list[str]) -> None:
    if len(set(ids)) != len(ids):
        raise ValueError("the same task appears more than once")


def _bulk_apply(ctx, checks: list[Callable[[], Any]], writes: list[Callable[[], Any]]) -> list:
    """Run every check, then every write, then publish once. Caller holds the lock.

    Nothing is written or published if a check fails. If a write raises partway, the
    earlier writes stay on disk, so publish anyway and let the error propagate.
    """
    for check in checks:
        check()
    results = []
    try:
        for write in writes:
            results.append(write())
    finally:
        ctx.bus.publish()
    return results


# The bulk routes come before the /tasks/{task_id}/... ones so "bulk" is never read as a task ID.
@router.post("/tasks/bulk/update")
def bulk_update(request: Request, body: BulkUpdateBody) -> list[dict]:
    ctx = request.app.state.ctx
    _reject_repeats([i.id for i in body.items])
    changes = [TaskChanges.model_validate(i.changes) for i in body.items]  # keeps null apart from not sent
    with ctx.lock:
        tasks = _bulk_apply(
            ctx,
            [lambda i=i, c=c: ctx.tasks.check_update(i.id, c) for i, c in zip(body.items, changes)],
            [lambda i=i, c=c: ctx.tasks.update(i.id, c) for i, c in zip(body.items, changes)],
        )
        return [t.model_dump(mode="json") for t in tasks]


@router.post("/tasks/bulk/done")
def bulk_done(request: Request, body: BulkDoneBody) -> list[dict]:
    ctx = request.app.state.ctx
    _reject_repeats(body.ids)
    with ctx.lock:
        tasks = _bulk_apply(
            ctx,
            [lambda i=i: ctx.tasks.get(i) for i in body.ids],  # get() raises TaskNotFound
            [lambda i=i: ctx.tasks.set_done(i, body.done) for i in body.ids],
        )
        return [t.model_dump(mode="json") for t in tasks]


@router.post("/tasks/bulk/delete", status_code=204)
def bulk_delete(request: Request, body: BulkIdsBody) -> Response:
    ctx = request.app.state.ctx
    _reject_repeats(body.ids)
    with ctx.lock:
        _bulk_apply(
            ctx,
            [lambda i=i: ctx.tasks.check_delete(i) for i in body.ids],
            [lambda i=i: ctx.tasks.delete(i) for i in body.ids],
        )
    return Response(status_code=204)


@router.post("/tasks/bulk/restore")
def bulk_restore(request: Request, body: BulkIdsBody) -> list[dict]:
    ctx = request.app.state.ctx
    _reject_repeats(body.ids)
    with ctx.lock:
        tasks = _bulk_apply(
            ctx,
            [lambda i=i: ctx.tasks.check_restore(i) for i in body.ids],
            [lambda i=i: ctx.tasks.restore(i) for i in body.ids],
        )
        return [t.model_dump(mode="json") for t in tasks]


@router.post("/tasks", status_code=201)
def create_task(request: Request, body: NewTask) -> dict:
    ctx = request.app.state.ctx
    with ctx.lock:
        task = ctx.tasks.create(body.title, body.project_id, body.task_type)
        ctx.bus.publish()
        return task.model_dump(mode="json")


@router.patch("/tasks/{task_id}")
def patch_task(request: Request, task_id: str, body: dict = Body(...)) -> dict:
    ctx = request.app.state.ctx
    changes = TaskChanges.model_validate(body)  # keeps "sent as null" apart from "not sent"
    with ctx.lock:
        task = ctx.tasks.update(task_id, changes)
        ctx.bus.publish()
        return task.model_dump(mode="json")


@router.post("/tasks/{task_id}/done")
def set_done(request: Request, task_id: str, body: DoneBody) -> dict:
    ctx = request.app.state.ctx
    with ctx.lock:
        task = ctx.tasks.set_done(task_id, body.done)
        ctx.bus.publish()
        return task.model_dump(mode="json")


@router.post("/tasks/{task_id}/move")
def move_task(request: Request, task_id: str, body: MoveBody) -> list[dict]:
    ctx = request.app.state.ctx
    with ctx.lock:
        cell = ctx.tasks.move(task_id, body.project_id, body.task_type, body.index)
        ctx.bus.publish()
        return [t.model_dump(mode="json") for t in cell]


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(request: Request, task_id: str) -> Response:
    ctx = request.app.state.ctx
    with ctx.lock:
        ctx.tasks.delete(task_id)
        ctx.bus.publish()
    return Response(status_code=204)


@router.post("/tasks/{task_id}/restore")
def restore_task(request: Request, task_id: str) -> dict:
    ctx = request.app.state.ctx
    with ctx.lock:
        task = ctx.tasks.restore(task_id)
        ctx.bus.publish()
        return task.model_dump(mode="json")


@router.post("/trash/empty")
def empty_trash(request: Request) -> dict:
    ctx = request.app.state.ctx
    with ctx.lock:
        removed = ctx.tasks.empty_trash()
        ctx.bus.publish()
        return {"removed": removed}
