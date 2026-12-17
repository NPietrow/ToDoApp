import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as api from '../src/lib/api'
import { planDelete, planDone, planDue, planStatus, planToday, runPlan } from '../src/lib/bulk'
import * as state from '../src/lib/state.svelte'
import * as today from '../src/lib/today'
import { clearToast, toast } from '../src/lib/toast.svelte'
import { makeTask, TODAY } from './fixtures'

beforeEach(() => {
  vi.spyOn(api, 'bulkUpdate').mockResolvedValue([])
  vi.spyOn(api, 'bulkDone').mockResolvedValue([])
  vi.spyOn(api, 'bulkDelete').mockResolvedValue()
  vi.spyOn(api, 'bulkRestore').mockResolvedValue([])
  vi.spyOn(state, 'refresh').mockResolvedValue()
})
afterEach(() => {
  vi.restoreAllMocks()
  clearToast()
})

const t = (id: string, extra: Partial<Parameters<typeof makeTask>[0]> = {}) => makeTask({ id, title: id, ...extra })

describe('plans', () => {
  test('planDone skips done tasks; undo un-ticks the same ones', async () => {
    const p = planDone([t('a'), t('b'), t('c', { status: 'done' })])
    expect(p.message).toBe('Marked 2 tasks done')
    expect(p.changed).toBe(2)
    await p.run()
    expect(api.bulkDone).toHaveBeenLastCalledWith(['a', 'b'], true)
    await p.undo()
    expect(api.bulkDone).toHaveBeenLastCalledWith(['a', 'b'], false)
  })
  test('planToday pins in order, skipping pinned and done; undo restores old values', async () => {
    const tasks = [
      t('a', { planned_for: '2026-11-01' }),
      t('b', { planned_for: TODAY }),
      t('c', { status: 'done' }),
      t('d'),
    ]
    const p = planToday(tasks, TODAY)
    expect(p.message).toBe('Added 2 tasks to today, 1 already there')
    expect(p.changed).toBe(2)
    await p.run()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([
      { id: 'a', changes: { planned_for: TODAY } },
      { id: 'd', changes: { planned_for: TODAY } },
    ])
    await p.undo()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([
      { id: 'a', changes: { planned_for: '2026-11-01' } },
      { id: 'd', changes: { planned_for: null } },
    ])
  })
  test('planStatus skips done tasks and says so', async () => {
    const p = planStatus([t('a'), t('b', { status: 'blocked' }), t('c', { status: 'done' })], 'in_progress')
    expect(p.message).toBe('Set status on 2 tasks, 1 done task skipped')
    await p.run()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([
      { id: 'a', changes: { status: 'in_progress' } },
      { id: 'b', changes: { status: 'in_progress' } },
    ])
    await p.undo()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([
      { id: 'a', changes: { status: 'not_started' } },
      { id: 'b', changes: { status: 'blocked' } },
    ])
  })
  test('planDue undo restores mixed old values', async () => {
    const p = planDue([t('a', { due_date: '2026-11-01' }), t('b')], '2026-12-01')
    expect(p.message).toBe('Set due date on 2 tasks')
    await p.run()
    await p.undo()
    expect(api.bulkUpdate).toHaveBeenLastCalledWith([
      { id: 'a', changes: { due_date: '2026-11-01' } },
      { id: 'b', changes: { due_date: null } },
    ])
  })
  test('planDelete uses bulkDelete and bulkRestore', async () => {
    const p = planDelete([t('a')])
    expect(p.message).toBe('Deleted 1 task')
    await p.run()
    expect(api.bulkDelete).toHaveBeenCalledWith(['a'])
    await p.undo()
    expect(api.bulkRestore).toHaveBeenCalledWith(['a'])
  })
  test('nothing to change', () => {
    const p = planDone([t('a', { status: 'done' }), t('b', { status: 'done' })])
    expect(p.changed).toBe(0)
    expect(p.message).toBe('Nothing to change: all 2 tasks are already done')
  })
})

describe('nothing-to-change messages', () => {
  test('planDue counts every task, done or not', () => {
    expect(planDue([t('a', { due_date: '2026-12-01' }), t('b', { due_date: '2026-12-01', status: 'done' })], '2026-12-01').message).toBe(
      'Nothing to change: 2 tasks already due then',
    )
    expect(planDue([t('a')], null).message).toBe('Nothing to change: 1 task already have no due date')
  })
  test('planStatus counts only open tasks and mentions skipped done ones', () => {
    const open = [t('a', { status: 'blocked' }), t('b', { status: 'blocked' })]
    expect(planStatus(open, 'blocked').message).toBe('Nothing to change: 2 tasks already have that status')
    expect(planStatus([...open, t('c', { status: 'done' })], 'blocked').message).toBe(
      'Nothing to change: 2 tasks already have that status, 1 done task skipped',
    )
    expect(planStatus([t('c', { status: 'done' }), t('d', { status: 'done' })], 'blocked').message).toBe(
      'Nothing to change: 2 tasks already done',
    )
  })
  test('planToday counts only open tasks and mentions skipped done ones', () => {
    const open = [t('a', { planned_for: TODAY }), t('b', { planned_for: TODAY })]
    expect(planToday(open, TODAY).message).toBe('Nothing to change: 2 tasks already on today')
    expect(planToday([...open, t('c', { status: 'done' }), t('d', { status: 'done' })], TODAY).message).toBe(
      'Nothing to change: 2 tasks already on today, 2 done tasks skipped',
    )
    expect(planToday([t('c', { status: 'done' })], TODAY).message).toBe('Nothing to change: 1 task already done')
  })
})

describe('planToday write order', () => {
  test('run and undo go through todayWrites, after any earlier pin', async () => {
    const order: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    void today.todayWrites(async () => {
      await gate
      order.push('star')
    })
    vi.mocked(api.bulkUpdate).mockImplementation(async () => {
      order.push('bulk')
      return []
    })
    const p = planToday([t('a')], TODAY)
    const run = p.run()
    await Promise.resolve()
    expect(api.bulkUpdate).not.toHaveBeenCalled()
    release()
    await run
    expect(order).toEqual(['star', 'bulk'])
    await p.undo()
    expect(api.bulkUpdate).toHaveBeenCalledTimes(2)
  })
})

describe('runPlan', () => {
  test('success refreshes and offers Undo, which undoes and refreshes', async () => {
    const plan = planDone([t('a')])
    expect(await runPlan(plan)).toBe(true)
    expect(state.refresh).toHaveBeenCalledTimes(1)
    expect(toast.current?.message).toBe('Marked 1 task done')
    expect(toast.current?.actionLabel).toBe('Undo')
    toast.current!.onAction!()
    await vi.waitFor(() => expect(api.bulkDone).toHaveBeenLastCalledWith(['a'], false))
    await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(2))
  })
  test('failure toasts and resolves false', async () => {
    vi.mocked(api.bulkDone).mockRejectedValue(new Error('boom'))
    expect(await runPlan(planDone([t('a')]))).toBe(false)
    expect(toast.current?.message).toBe("Couldn't update the tasks. Try again.")
    expect(toast.current?.actionLabel).toBeUndefined()
  })
  test('undo failure toasts the reason', async () => {
    vi.mocked(api.bulkRestore).mockRejectedValue(new Error('nope'))
    await runPlan(planDelete([t('a')]))
    toast.current!.onAction!()
    await vi.waitFor(() => expect(toast.current?.message).toBe("Couldn't undo: nope"))
  })
  test('changed 0 makes no call, plain toast, resolves true', async () => {
    expect(await runPlan(planDone([t('a', { status: 'done' })]))).toBe(true)
    expect(api.bulkDone).not.toHaveBeenCalled()
    expect(toast.current?.actionLabel).toBeUndefined()
    expect(toast.current?.message).toMatch(/^Nothing to change/)
  })
})
