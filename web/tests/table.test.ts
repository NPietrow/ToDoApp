import { describe, expect, test } from 'vitest'
import {
  DEFAULT_FILTERS,
  DEFAULT_SORT,
  UNSORTED,
  clickBox,
  clickHeader,
  headerState,
  nextSort,
  prune,
  sortRows,
  tableRows,
} from '../src/lib/table'
import { makeProject, makeTask, TODAY } from './fixtures'

const P1 = makeProject({ id: 'p1', name: 'One', position: 0 })
const P2 = makeProject({ id: 'p2', name: 'Two', position: 1 })
const PC = makeProject({ id: 'pc', name: 'Closed', position: 2, status: 'closed' })
const projects = [P2, P1, PC]
const ids = (ts: { id: string }[]) => ts.map((t) => t.id)

describe('sortRows', () => {
  const overdue = makeTask({ id: 'a', title: 'a', due_date: '2026-11-10' })
  const today = makeTask({ id: 'b', title: 'b', due_date: TODAY })
  const later = makeTask({ id: 'c', title: 'c', due_date: '2026-11-20' })
  const undated = makeTask({ id: 'd', title: 'd' })
  const rows = [undated, later, today, overdue]

  test('due ascending, undated last', () => {
    expect(ids(sortRows(rows, DEFAULT_SORT, projects, TODAY))).toEqual(['a', 'b', 'c', 'd'])
  })
  test('due descending, undated still last', () => {
    expect(ids(sortRows(rows, { key: 'due', dir: 'desc' }, projects, TODAY))).toEqual(['c', 'b', 'a', 'd'])
  })
  test('project follows position, Unsorted last', () => {
    const t1 = makeTask({ id: 't1', title: 'x', project_id: 'p2' })
    const t2 = makeTask({ id: 't2', title: 'x', project_id: null })
    const t3 = makeTask({ id: 't3', title: 'x', project_id: 'p1' })
    expect(ids(sortRows([t1, t2, t3], { key: 'project', dir: 'asc' }, projects, TODAY))).toEqual(['t3', 't1', 't2'])
    expect(ids(sortRows([t1, t2, t3], { key: 'project', dir: 'desc' }, projects, TODAY))).toEqual(['t1', 't3', 't2'])
  })
  test('ties fall back to project, task type, then order', () => {
    const a = makeTask({ id: 'a', title: 'a', project_id: 'p2', task_type: 'urgent', order: 0 })
    const b = makeTask({ id: 'b', title: 'b', project_id: 'p1', task_type: 'quick', order: 5 })
    const c = makeTask({ id: 'c', title: 'c', project_id: 'p1', task_type: 'urgent', order: 2 })
    const d = makeTask({ id: 'd', title: 'd', project_id: 'p1', task_type: 'urgent', order: 1 })
    expect(ids(sortRows([a, b, c, d], DEFAULT_SORT, projects, TODAY))).toEqual(['d', 'c', 'b', 'a'])
  })
  test('title ignores case; status and task type use their orders', () => {
    const x = makeTask({ id: 'x', title: 'banana', status: 'blocked', task_type: 'objective' })
    const y = makeTask({ id: 'y', title: 'Apple', status: 'not_started', task_type: 'quick' })
    expect(ids(sortRows([x, y], { key: 'title', dir: 'asc' }, projects, TODAY))).toEqual(['y', 'x'])
    expect(ids(sortRows([x, y], { key: 'status', dir: 'asc' }, projects, TODAY))).toEqual(['y', 'x'])
    expect(ids(sortRows([x, y], { key: 'task_type', dir: 'asc' }, projects, TODAY))).toEqual(['y', 'x'])
  })
  test('today sorts pinned first and unpinned last in both directions', () => {
    const p = makeTask({ id: 'p', title: 'p', planned_for: TODAY })
    const q = makeTask({ id: 'q', title: 'q' })
    const old = makeTask({ id: 'o', title: 'o', planned_for: '2026-11-01' })
    expect(ids(sortRows([q, old, p], { key: 'today', dir: 'asc' }, projects, TODAY))).toEqual(['p', 'o', 'q'])
    expect(ids(sortRows([q, p], { key: 'today', dir: 'desc' }, projects, TODAY))).toEqual(['p', 'q'])
  })
  test('does not mutate its input', () => {
    const input = [...rows]
    sortRows(input, DEFAULT_SORT, projects, TODAY)
    expect(ids(input)).toEqual(ids(rows))
  })
})

describe('nextSort', () => {
  test('same key flips, new key is ascending', () => {
    expect(nextSort({ key: 'due', dir: 'asc' }, 'due')).toEqual({ key: 'due', dir: 'desc' })
    expect(nextSort({ key: 'due', dir: 'desc' }, 'title')).toEqual({ key: 'title', dir: 'asc' })
  })
})

describe('tableRows', () => {
  test('excludes closed projects, includes unknown and null as Unsorted', () => {
    const tasks = [
      makeTask({ id: 'k', title: 'k', project_id: 'p1' }),
      makeTask({ id: 'c', title: 'c', project_id: 'pc' }),
      makeTask({ id: 'u', title: 'u', project_id: 'gone' }),
      makeTask({ id: 'n', title: 'n', project_id: null }),
    ]
    expect(ids(tableRows(tasks, projects, DEFAULT_FILTERS, TODAY))).toEqual(['k', 'u', 'n'])
  })
  test('text matches title or description, trimmed, ignoring case', () => {
    const tasks = [
      makeTask({ id: 'a', title: 'Report' }),
      makeTask({ id: 'b', title: 'x', description: 'see the REPORT' }),
      makeTask({ id: 'c', title: 'nothing' }),
    ]
    expect(ids(tableRows(tasks, projects, { ...DEFAULT_FILTERS, text: '  report ' }, TODAY))).toEqual(['a', 'b'])
  })
  test('hiddenProjects can hide Unsorted, a project, a type or a status', () => {
    const tasks = [
      makeTask({ id: 'a', title: 'a', project_id: null }),
      makeTask({ id: 'b', title: 'b', project_id: 'p1', task_type: 'quick' }),
      makeTask({ id: 'c', title: 'c', project_id: 'p2', status: 'blocked' }),
    ]
    const f = DEFAULT_FILTERS
    expect(ids(tableRows(tasks, projects, { ...f, hiddenProjects: [UNSORTED] }, TODAY))).toEqual(['b', 'c'])
    expect(ids(tableRows(tasks, projects, { ...f, hiddenProjects: ['p1'] }, TODAY))).toEqual(['a', 'c'])
    expect(ids(tableRows(tasks, projects, { ...f, hiddenTypes: ['quick'] }, TODAY))).toEqual(['a', 'c'])
    expect(ids(tableRows(tasks, projects, { ...f, hiddenStatuses: ['blocked'] }, TODAY))).toEqual(['a', 'b'])
  })
  test('done tasks: hidden when off (even today), 14-day window when on', () => {
    const doneAt = (daysAgo: number) => new Date(2026, 10, 13 - daysAgo, 12, 0).toISOString()
    const tasks = [
      makeTask({ id: 'd0', title: 'd0', status: 'done', completed_at: doneAt(0) }),
      makeTask({ id: 'd13', title: 'd13', status: 'done', completed_at: doneAt(13) }),
      makeTask({ id: 'd14', title: 'd14', status: 'done', completed_at: doneAt(14) }),
    ]
    expect(tableRows(tasks, projects, DEFAULT_FILTERS, TODAY)).toEqual([])
    const on = { ...DEFAULT_FILTERS, showCompleted: true }
    expect(ids(tableRows(tasks, projects, on, TODAY))).toEqual(['d0', 'd13'])
    expect(tableRows(tasks, projects, { ...on, hiddenStatuses: ['done'] }, TODAY)).toEqual([])
  })
})

describe('selection', () => {
  const visible = ['a', 'b', 'c', 'd']
  test('plain click toggles and sets the anchor', () => {
    const s = clickBox({ ids: [], anchor: null }, visible, 'b', false)
    expect(s).toEqual({ ids: ['b'], anchor: 'b' })
    expect(clickBox(s, visible, 'b', false)).toEqual({ ids: [], anchor: 'b' })
  })
  test('shift-click over an unselected row selects the range and moves the anchor', () => {
    const s = clickBox({ ids: ['d'], anchor: 'd' }, visible, 'b', true)
    expect(new Set(s.ids)).toEqual(new Set(['b', 'c', 'd']))
    expect(s.anchor).toBe('b')
  })
  test('shift-click on a selected row clears the range and moves the anchor', () => {
    const s = clickBox({ ids: ['a', 'b', 'c', 'd'], anchor: 'a' }, visible, 'c', true)
    expect(s.ids).toEqual(['d'])
    expect(s.anchor).toBe('c')
  })
  test('shift-click from an unticked anchor clears the range', () => {
    const s = clickBox({ ids: ['b', 'c'], anchor: 'a' }, visible, 'c', true)
    expect(s.ids).toEqual([])
    expect(s.anchor).toBe('c')
  })
  test('shift-click with no anchor acts as a plain click', () => {
    expect(clickBox({ ids: [], anchor: null }, visible, 'c', true)).toEqual({ ids: ['c'], anchor: 'c' })
  })
  test('headerState and clickHeader', () => {
    expect(headerState({ ids: [], anchor: null }, visible)).toBe('none')
    expect(headerState({ ids: ['a'], anchor: 'a' }, visible)).toBe('some')
    expect(headerState({ ids: [...visible], anchor: 'a' }, visible)).toBe('all')
    expect(clickHeader({ ids: [], anchor: null }, visible).ids).toEqual(visible)
    expect(clickHeader({ ids: ['a'], anchor: 'a' }, visible)).toEqual({ ids: [], anchor: null })
    expect(clickHeader({ ids: [...visible], anchor: 'a' }, visible).ids).toEqual([])
  })
  test('prune drops hidden ids and the anchor if it went', () => {
    expect(prune({ ids: ['a', 'x'], anchor: 'x' }, visible)).toEqual({ ids: ['a'], anchor: null })
    expect(prune({ ids: ['a', 'x'], anchor: 'a' }, visible)).toEqual({ ids: ['a'], anchor: 'a' })
  })
})
