import pytest

from todoapp.models import new_id


def _project(client, name="Twin Pilot"):
    return client.post("/api/projects", json={"name": name}).json()["id"]


def test_create_tick_move_delete_flow(client):
    pid = client.post("/api/projects", json={"name": "Twin Pilot"}).json()["id"]
    t = client.post("/api/tasks", json={"title": "Chase Sam", "project_id": pid, "task_type": "quick"}).json()
    assert client.post(f"/api/tasks/{t['id']}/done", json={"done": True}).json()["status"] == "done"
    cell = client.post(f"/api/tasks/{t['id']}/move", json={"project_id": pid, "task_type": "urgent", "index": 0}).json()
    assert cell[0]["id"] == t["id"] and cell[0]["task_type"] == "urgent"
    assert client.delete(f"/api/tasks/{t['id']}").status_code == 204
    assert client.get("/api/state").json()["tasks"] == []
    assert client.post(f"/api/tasks/{t['id']}/restore").json()["title"] == "Chase Sam"


def test_create_needs_only_a_title(client):
    r = client.post("/api/tasks", json={"title": "Just this"})
    assert r.status_code == 201
    body = r.json()
    assert body["project_id"] is None and body["task_type"] == "general"
    assert isinstance(body["created_at"], str)


def test_empty_title_is_422(client):
    assert client.post("/api/tasks", json={"title": "   "}).status_code == 422
    assert client.post("/api/tasks", json={}).status_code == 422


def test_unknown_task_404_and_bad_id_404(client):
    assert client.patch(f"/api/tasks/{new_id()}", json={"title": "x"}).status_code == 404
    assert client.patch("/api/tasks/..%2F..%2Fsecret", json={"title": "x"}).status_code == 404


@pytest.mark.parametrize(
    "method, path, body",
    [
        ("patch", "", {"title": "x"}),
        ("post", "/done", {"done": True}),
        ("post", "/move", {"project_id": None, "task_type": "quick", "index": 0}),
        ("delete", "", None),
        ("post", "/restore", None),
    ],
)
def test_every_task_route_404s_on_unknown_task(client, method, path, body):
    for task_id in (new_id(), "not-a-uuid"):
        kwargs = {"json": body} if body is not None else {}
        assert getattr(client, method)(f"/api/tasks/{task_id}{path}", **kwargs).status_code == 404


def test_patch_distinguishes_null_from_unset(client):
    t = client.post("/api/tasks", json={"title": "A"}).json()
    client.patch(f"/api/tasks/{t['id']}", json={"due_date": "2026-12-01", "description": "keep"})
    r = client.patch(f"/api/tasks/{t['id']}", json={"due_date": None}).json()
    assert r["due_date"] is None and r["description"] == "keep"


def test_patch_empty_title_is_422(client):
    t = client.post("/api/tasks", json={"title": "A"}).json()
    assert client.patch(f"/api/tasks/{t['id']}", json={"title": " "}).status_code == 422


def test_trash_empty(client):
    t = client.post("/api/tasks", json={"title": "A"}).json()
    client.delete(f"/api/tasks/{t['id']}")
    assert client.post("/api/trash/empty").json() == {"removed": 1}
    assert client.post(f"/api/tasks/{t['id']}/restore").status_code == 404


def test_every_write_publishes_on_the_bus(client, monkeypatch):
    calls = []
    monkeypatch.setattr(client.app.state.ctx.bus, "publish", lambda kind="changed": calls.append(kind))
    pid = _project(client)
    t = client.post("/api/tasks", json={"title": "A", "project_id": pid}).json()
    client.patch(f"/api/tasks/{t['id']}", json={"title": "B"})
    client.post(f"/api/tasks/{t['id']}/done", json={"done": True})
    client.post(f"/api/tasks/{t['id']}/move", json={"project_id": pid, "task_type": "quick", "index": 0})
    client.delete(f"/api/tasks/{t['id']}")
    client.post(f"/api/tasks/{t['id']}/restore")
    client.post("/api/trash/empty")
    assert calls == ["changed"] * 8  # project create + 7 task writes
    before = len(calls)
    client.patch(f"/api/tasks/{new_id()}", json={"title": "x"})  # failed write: no event
    assert len(calls) == before


# ---- bulk routes ----


def _tasks(client, n, pid=None):
    return [client.post("/api/tasks", json={"title": f"T{i}", "project_id": pid}).json()["id"] for i in range(n)]


def _publishes(client, monkeypatch):
    calls = []
    monkeypatch.setattr(client.app.state.ctx.bus, "publish", lambda kind="changed": calls.append(kind))
    return calls


def test_bulk_update_sets_each_items_changes(client):
    a, b = _tasks(client, 2)
    r = client.post("/api/tasks/bulk/update", json={"items": [
        {"id": a, "changes": {"due_date": "2026-12-11"}},
        {"id": b, "changes": {"due_date": None, "status": "in_progress"}}]})
    assert r.status_code == 200
    assert [t["due_date"] for t in r.json()] == ["2026-12-11", None]
    assert r.json()[1]["status"] == "in_progress"


def test_bulk_update_pins_in_request_order(client):
    a, b, c = _tasks(client, 3)
    client.patch(f"/api/tasks/{a}", json={"planned_for": "2026-12-07"})
    client.post("/api/tasks/bulk/update", json={"items": [
        {"id": c, "changes": {"planned_for": "2026-12-07"}},
        {"id": b, "changes": {"planned_for": "2026-12-07"}}]})
    by_id = {t["id"]: t["today_order"] for t in client.get("/api/state").json()["tasks"]}
    assert by_id[a] < by_id[c] < by_id[b] and by_id[b] == by_id[c] + 1


def _rej_update_empty(ids):
    return "/api/tasks/bulk/update", {"items": []}


def _rej_update_duplicate(ids):
    return "/api/tasks/bulk/update", {"items": [{"id": ids[0], "changes": {}}, {"id": ids[0], "changes": {}}]}


def _rej_update_invalid_change(ids):
    return "/api/tasks/bulk/update", {"items": [
        {"id": ids[1], "changes": {"title": "Fine"}}, {"id": ids[0], "changes": {"title": "   "}}]}


def _rej_done_empty(ids):
    return "/api/tasks/bulk/done", {"ids": [], "done": True}


def _rej_done_duplicate(ids):
    return "/api/tasks/bulk/done", {"ids": [ids[0], ids[0]], "done": True}


def _rej_done_missing(ids):
    return "/api/tasks/bulk/done", {"ids": [ids[0], new_id()], "done": True}


def _rej_delete_duplicate(ids):
    return "/api/tasks/bulk/delete", {"ids": [ids[0], ids[0]]}


def _rej_delete_empty(ids):
    return "/api/tasks/bulk/delete", {"ids": []}


def _rej_restore_duplicate(ids):
    return "/api/tasks/bulk/restore", {"ids": [ids[0], ids[0]]}


def _rej_restore_not_in_trash(ids):
    return "/api/tasks/bulk/restore", {"ids": [ids[0]]}  # live, not trashed


@pytest.mark.parametrize("build, status", [
    (_rej_update_empty, 422), (_rej_update_duplicate, 422), (_rej_update_invalid_change, 422),
    (_rej_done_empty, 422), (_rej_done_duplicate, 422), (_rej_done_missing, 404),
    (_rej_delete_empty, 422), (_rej_delete_duplicate, 422),
    (_rej_restore_duplicate, 422), (_rej_restore_not_in_trash, 404),
])
def test_bulk_rejections_write_nothing(client, monkeypatch, build, status):
    ids = _tasks(client, 2)
    before = client.get("/api/state").json()["tasks"]
    calls = _publishes(client, monkeypatch)
    path, body = build(ids)
    assert client.post(path, json=body).status_code == status
    assert client.get("/api/state").json()["tasks"] == before
    assert calls == []


def test_bulk_update_unknown_id_404s_and_writes_nothing(client, monkeypatch):
    (a,) = _tasks(client, 1)
    calls = _publishes(client, monkeypatch)
    r = client.post("/api/tasks/bulk/update", json={"items": [
        {"id": a, "changes": {"title": "New"}}, {"id": new_id(), "changes": {"title": "New"}}]})
    assert r.status_code == 404
    assert client.get("/api/state").json()["tasks"][0]["title"] == "T0"
    assert calls == []


def test_bulk_done_then_undone_round_trips(client):
    a, b = _tasks(client, 2)
    client.patch(f"/api/tasks/{a}", json={"status": "blocked"})
    done = client.post("/api/tasks/bulk/done", json={"ids": [a, b], "done": True}).json()
    assert {t["status"] for t in done} == {"done"} and all(t["completed_at"] for t in done)
    back = client.post("/api/tasks/bulk/done", json={"ids": [a, b], "done": False}).json()
    assert [t["status"] for t in back] == ["blocked", "not_started"]
    assert all(t["completed_at"] is None for t in back)


def test_bulk_delete_then_restore_round_trips(client):
    ids = _tasks(client, 3)
    assert client.post("/api/tasks/bulk/delete", json={"ids": ids}).status_code == 204
    assert client.get("/api/state").json()["tasks"] == []
    assert len(client.post("/api/tasks/bulk/restore", json={"ids": ids}).json()) == 3


def test_bulk_delete_with_one_missing_deletes_none(client):
    ids = _tasks(client, 2)
    assert client.post("/api/tasks/bulk/delete", json={"ids": [*ids, new_id()]}).status_code == 404
    assert {t["id"] for t in client.get("/api/state").json()["tasks"]} == set(ids)


def test_bulk_routes_publish_once(client, monkeypatch):
    ids = _tasks(client, 3)
    calls = _publishes(client, monkeypatch)
    client.post("/api/tasks/bulk/update", json={"items": [{"id": i, "changes": {"title": "Z"}} for i in ids]})
    assert len(calls) == 1
    client.post("/api/tasks/bulk/done", json={"ids": ids, "done": True})
    assert len(calls) == 2
    client.post("/api/tasks/bulk/delete", json={"ids": ids})
    assert len(calls) == 3
    client.post("/api/tasks/bulk/restore", json={"ids": ids})
    assert len(calls) == 4


def test_bulk_publishes_even_if_a_write_fails_partway(client, monkeypatch):
    ids = _tasks(client, 3)
    calls = _publishes(client, monkeypatch)
    repo = client.app.state.ctx.tasks
    real = repo.set_done
    seen = []

    def flaky(task_id, done):
        if seen:
            raise OSError("disk full")
        seen.append(task_id)
        return real(task_id, done)

    monkeypatch.setattr(repo, "set_done", flaky)
    with pytest.raises(OSError):
        client.post("/api/tasks/bulk/done", json={"ids": ids, "done": True})
    assert len(calls) == 1


def test_bulk_lists_over_1000_are_422(client):
    assert client.post("/api/tasks/bulk/delete", json={"ids": [new_id() for _ in range(1001)]}).status_code == 422


def test_bulk_done_and_restore_are_not_taken_as_task_ids(client):
    # Without the bulk routes declared first, "bulk" would match /tasks/{task_id}/done.
    assert client.post("/api/tasks/bulk/done", json={"ids": [], "done": True}).status_code == 422
    assert client.post("/api/tasks/bulk/restore", json={"ids": []}).status_code == 422
    a, = _tasks(client, 1)
    assert client.post("/api/tasks/bulk/done", json={"ids": [a], "done": True}).json()[0]["id"] == a
