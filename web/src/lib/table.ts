// Pure helpers behind the Table view: which rows show, how they sort, and how the
// selection boxes behave.
import { addDays, localDateOf } from './dates'
import { TASK_TYPES, type Project, type Status, type Task, type TaskType } from './types'

export type SortKey = 'title' | 'project' | 'task_type' | 'status' | 'due' | 'today'
export interface SortState {
  key: SortKey
  dir: 'asc' | 'desc'
}
export const DEFAULT_SORT: SortState = { key: 'due', dir: 'asc' }

/** The Projects-filter key for tasks with no project. */
export const UNSORTED = 'unsorted'

export interface TableFilters {
  text: string
  /** Project ids, or UNSORTED. */
  hiddenProjects: string[]
  hiddenTypes: TaskType[]
  hiddenStatuses: Status[]
  showCompleted: boolean
}
export const DEFAULT_FILTERS: TableFilters = {
  text: '',
  hiddenProjects: [],
  hiddenTypes: [],
  hiddenStatuses: [],
  showCompleted: false,
}

/**
 * Tasks in active projects or Unsorted (no project, or one that isn't known at all; tasks of
 * closed projects are excluded), after the filters. Done tasks show only when `showCompleted`
 * is on and they were completed within the last 14 days, today included.
 */
export function tableRows(tasks: Task[], projects: Project[], f: TableFilters, today: string): Task[] {
  const byId = new Map(projects.map((p) => [p.id, p]))
  const text = f.text.trim().toLowerCase()
  const earliest = addDays(today, -13)
  return tasks.filter((t) => {
    const project = t.project_id === null ? undefined : byId.get(t.project_id)
    if (project && project.status !== 'active') return false
    const key = project ? project.id : UNSORTED
    if (f.hiddenProjects.includes(key)) return false
    if (f.hiddenTypes.includes(t.task_type)) return false
    if (f.hiddenStatuses.includes(t.status)) return false
    if (t.status === 'done') {
      if (!f.showCompleted) return false
      if (t.completed_at !== null && localDateOf(t.completed_at) < earliest) return false
    }
    if (text && !t.title.toLowerCase().includes(text) && !(t.description ?? '').toLowerCase().includes(text)) {
      return false
    }
    return true
  })
}

const STATUS_RANK: Record<Status, number> = { not_started: 0, in_progress: 1, blocked: 2, done: 3 }
const TYPE_RANK = new Map(TASK_TYPES.map((t, i) => [t.key, i]))

const cmp = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0)

export function sortRows(rows: Task[], s: SortState, projects: Project[], today: string): Task[] {
  const position = new Map(projects.map((p) => [p.id, p.position]))
  /** Unsorted (no project, or an unknown one) comes after every project. */
  const projectRank = (t: Task) =>
    (t.project_id === null ? undefined : position.get(t.project_id)) ?? Number.MAX_SAFE_INTEGER
  const typeRank = (t: Task) => TYPE_RANK.get(t.task_type) ?? 99
  const sign = s.dir === 'asc' ? 1 : -1

  /** The key's value, or null when empty (empty sorts last in either direction). */
  const value = (t: Task): number | string | null => {
    switch (s.key) {
      case 'title':
        return t.title.toLowerCase()
      case 'project':
        return t.project_id !== null && position.has(t.project_id) ? projectRank(t) : null
      case 'task_type':
        return typeRank(t)
      case 'status':
        return STATUS_RANK[t.status]
      case 'due':
        return t.due_date
      case 'today':
        return t.planned_for === today && t.status !== 'done' ? 0 : null
    }
  }

  return [...rows].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va === null && vb !== null) return 1
    if (vb === null && va !== null) return -1
    if (va !== null && vb !== null) {
      const c =
        s.key === 'title' ? String(va).localeCompare(String(vb), undefined, { sensitivity: 'base' }) : cmp(va, vb)
      if (c !== 0) return c * sign
    }
    return (
      cmp(projectRank(a), projectRank(b)) ||
      cmp(typeRank(a), typeRank(b)) ||
      cmp(a.order, b.order) ||
      cmp(a.id, b.id)
    )
  })
}

/** Clicking the sorted column flips its direction; a new column starts ascending. */
export function nextSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  return { key, dir: 'asc' }
}

export interface Selection {
  ids: string[]
  anchor: string | null
}

/**
 * Click a row's box. Shift with a visible anchor gives every row from the anchor to this one
 * (in visible order) the state a plain click on this box would give it: cleared if this box
 * is selected, selected if not. Either way the anchor moves to the clicked row.
 */
export function clickBox(sel: Selection, visible: string[], id: string, shift: boolean): Selection {
  const selected = sel.ids.includes(id)
  const from = sel.anchor === null ? -1 : visible.indexOf(sel.anchor)
  const to = visible.indexOf(id)
  if (shift && from !== -1 && to !== -1) {
    const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1)
    const ids = selected
      ? sel.ids.filter((i) => !range.includes(i))
      : [...sel.ids, ...range.filter((r) => !sel.ids.includes(r))]
    return { ids, anchor: id }
  }
  const ids = selected ? sel.ids.filter((i) => i !== id) : [...sel.ids, id]
  return { ids, anchor: id }
}

export function headerState(sel: Selection, visible: string[]): 'none' | 'some' | 'all' {
  const n = visible.filter((id) => sel.ids.includes(id)).length
  if (n === 0) return 'none'
  return n === visible.length ? 'all' : 'some'
}

/** None selects every visible row; some or all clears. */
export function clickHeader(sel: Selection, visible: string[]): Selection {
  if (headerState(sel, visible) === 'none') return { ids: [...visible], anchor: sel.anchor }
  return { ids: [], anchor: null }
}

/** Drop selected rows that are no longer visible; clear the anchor if it went too. */
export function prune(sel: Selection, visible: string[]): Selection {
  const keep = new Set(visible)
  return {
    ids: sel.ids.filter((id) => keep.has(id)),
    anchor: sel.anchor !== null && keep.has(sel.anchor) ? sel.anchor : null,
  }
}
