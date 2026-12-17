import { afterEach, expect, test, vi } from 'vitest'
import {
  ApiError,
  bulkDelete,
  bulkDone,
  bulkRestore,
  bulkUpdate,
  closeProject,
  createProject,
  deleteTask,
  moveTask,
  patchTask,
  putNotes,
} from '../src/lib/api'

afterEach(() => vi.restoreAllMocks())

test('api throws ApiError with server detail', async () => {
  globalThis.fetch = vi.fn(
    async () =>
      new Response(JSON.stringify({ detail: "A project called 'X' already exists" }), { status: 409 }),
  )
  await expect(createProject('X')).rejects.toMatchObject({
    status: 409,
    message: "A project called 'X' already exists",
  })
  await expect(createProject('X')).rejects.toBeInstanceOf(ApiError)
})

test('api sends JSON with same-origin credentials', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response('{}', { status: 200 }))
  globalThis.fetch = f
  await patchTask('id1', { due_date: null })
  expect(f).toHaveBeenCalledWith(
    '/api/tasks/id1',
    expect.objectContaining({
      method: 'PATCH',
      body: '{"due_date":null}',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }),
  )
})

test('204 resolves to undefined and bodyless calls send no body or content type', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response(null, { status: 204 }))
  globalThis.fetch = f
  await expect(deleteTask('id1')).resolves.toBeUndefined()
  const init = f.mock.calls[0][1]!
  expect(init.method).toBe('DELETE')
  expect(init.body).toBeUndefined()
  expect(init.headers).toBeUndefined()
  await expect(putNotes('p1', 'hi')).resolves.toBeUndefined()
})

test('422 validation array is joined into one message', async () => {
  globalThis.fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ detail: [{ msg: 'Field required', loc: ['body', 'x'] }, { msg: 'Bad value' }] }),
        { status: 422 },
      ),
  )
  await expect(createProject('X')).rejects.toMatchObject({
    status: 422,
    message: 'Field required; Bad value',
  })
})

test('non-JSON error falls back to the status text', async () => {
  globalThis.fetch = vi.fn(
    async () => new Response('boom', { status: 500, statusText: 'Internal Server Error' }),
  )
  await expect(createProject('X')).rejects.toMatchObject({
    status: 500,
    message: 'Internal Server Error',
  })
})

test('closeProject sends move_open_to, null when omitted', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response('{}', { status: 200 }))
  globalThis.fetch = f
  await closeProject('a', null)
  await closeProject('a', 'b')
  expect(f.mock.calls[0][1]).toMatchObject({ body: '{"move_open_to":null}' })
  expect(f.mock.calls[1][1]).toMatchObject({ body: '{"move_open_to":"b"}' })
  expect(f.mock.calls[0][0]).toBe('/api/projects/a/close')
})

test('moveTask accepts null project (Unsorted)', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response('[]', { status: 200 }))
  globalThis.fetch = f
  await moveTask('t', null, 'urgent', 2)
  expect(f.mock.calls[0][1]).toMatchObject({
    body: '{"project_id":null,"task_type":"urgent","index":2}',
  })
})

test('keepalive is passed through, with the same method, credentials and content type', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response(null, { status: 204 }))
  globalThis.fetch = f
  await putNotes('p1', 'hi', { keepalive: true })
  await putNotes('p1', 'hi')
  expect(f.mock.calls[0][1]).toEqual({
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: '{"text":"hi"}',
    keepalive: true,
  })
  expect(f.mock.calls[1][1]).not.toHaveProperty('keepalive')
  f.mockImplementation(async () => new Response('{}', { status: 200 }))
  await patchTask('t1', { title: 'x' }, { keepalive: true })
  expect(f.mock.calls[2][1]).toMatchObject({ method: 'PATCH', keepalive: true })
})

test('bulk calls POST the right path and body', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response('[]', { status: 200 }))
  globalThis.fetch = f
  await expect(bulkUpdate([{ id: 'a', changes: { due_date: '2026-12-25' } }])).resolves.toEqual([])
  await bulkDone(['a', 'b'], true)
  await bulkRestore(['a'])
  const calls = f.mock.calls.map(([path, init]) => [path, init!.method, init!.body])
  expect(calls).toEqual([
    ['/api/tasks/bulk/update', 'POST', '{"items":[{"id":"a","changes":{"due_date":"2026-12-25"}}]}'],
    ['/api/tasks/bulk/done', 'POST', '{"ids":["a","b"],"done":true}'],
    ['/api/tasks/bulk/restore', 'POST', '{"ids":["a"]}'],
  ])
})

test('bulkDelete POSTs ids and resolves on 204', async () => {
  const f = vi.fn(async (_p: RequestInfo | URL, _i?: RequestInit) => new Response(null, { status: 204 }))
  globalThis.fetch = f
  await expect(bulkDelete(['a', 'b'])).resolves.toBeUndefined()
  expect(f.mock.calls[0][0]).toBe('/api/tasks/bulk/delete')
  expect(f.mock.calls[0][1]!.method).toBe('POST')
  expect(f.mock.calls[0][1]!.body).toBe('{"ids":["a","b"]}')
})
