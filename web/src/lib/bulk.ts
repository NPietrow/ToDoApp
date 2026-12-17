// Bulk actions on the Table's selection. Each planner works out what will really change and
// builds the exact inverse for Undo; runPlan runs it and reports through a toast.
import { bulkDelete, bulkDone, bulkRestore, bulkUpdate } from './api'
import { refresh } from './state.svelte'
import { todayWrites } from './today'
import { showToast } from './toast.svelte'
import type { Status, Task, TaskChanges } from './types'

export interface BulkPlan {
  /** The API call. */
  run: () => Promise<unknown>
  /** The inverse API call. */
  undo: () => Promise<unknown>
  /** The toast text. */
  message: string
  /** 0 means nothing to do: no call, and the toast says so. */
  changed: number
}

const tasksOf = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`
const ids = (ts: Task[]) => ts.map((t) => t.id)
const skippedNote = (n: number) => (n > 0 ? `, ${n} done ${n === 1 ? 'task' : 'tasks'} skipped` : '')

/** Update the same field on each task, with undo putting each old value back. */
function updatePlan<K extends keyof TaskChanges>(
  changed: Task[],
  field: K,
  value: TaskChanges[K],
  old: (t: Task) => TaskChanges[K],
  message: string,
): BulkPlan {
  return {
    run: () => bulkUpdate(changed.map((t) => ({ id: t.id, changes: { [field]: value } }))),
    undo: () => bulkUpdate(changed.map((t) => ({ id: t.id, changes: { [field]: old(t) } }))),
    message,
    changed: changed.length,
  }
}

export function planDue(tasks: Task[], due: string | null): BulkPlan {
  const changed = tasks.filter((t) => t.due_date !== due)
  const message =
    changed.length === 0
      ? `Nothing to change: ${tasksOf(tasks.length)} already ${due === null ? 'have no due date' : 'due then'}`
      : `Set due date on ${tasksOf(changed.length)}`
  return updatePlan(changed, 'due_date', due, (t) => t.due_date, message)
}

export function planStatus(tasks: Task[], status: Exclude<Status, 'done'>): BulkPlan {
  const open = tasks.filter((t) => t.status !== 'done')
  const skipped = tasks.length - open.length
  const changed = open.filter((t) => t.status !== status)
  const message =
    changed.length === 0
      ? open.length === 0
        ? `Nothing to change: ${tasksOf(tasks.length)} already done`
        : `Nothing to change: ${tasksOf(open.length)} already have that status${skippedNote(skipped)}`
      : `Set status on ${tasksOf(changed.length)}${skippedNote(skipped)}`
  return updatePlan(changed, 'status', status, (t) => t.status, message)
}

/** `tasks` must be in Table row order: they are pinned in that order. */
export function planToday(tasks: Task[], today: string): BulkPlan {
  const open = tasks.filter((t) => t.status !== 'done')
  const already = open.filter((t) => t.planned_for === today).length
  const skipped = tasks.length - open.length
  const changed = open.filter((t) => t.planned_for !== today)
  const message =
    changed.length === 0
      ? open.length === 0
        ? `Nothing to change: ${tasksOf(tasks.length)} already done`
        : `Nothing to change: ${tasksOf(open.length)} already on today${skippedNote(skipped)}`
      : `Added ${tasksOf(changed.length)} to today` + (already > 0 ? `, ${already} already there` : '')
  const plan = updatePlan(changed, 'planned_for', today, (t) => t.planned_for, message)
  // Pins go to the server one at a time in click order, like the star (see setPinned).
  return { ...plan, run: () => todayWrites(plan.run), undo: () => todayWrites(plan.undo) }
}

export function planDone(tasks: Task[]): BulkPlan {
  const ticked = ids(tasks.filter((t) => t.status !== 'done'))
  return {
    run: () => bulkDone(ticked, true),
    undo: () => bulkDone(ticked, false),
    message:
      ticked.length === 0
        ? `Nothing to change: ${tasks.length === 1 ? 'the task is' : `all ${tasks.length} tasks are`} already done`
        : `Marked ${tasksOf(ticked.length)} done`,
    changed: ticked.length,
  }
}

export function planDelete(tasks: Task[]): BulkPlan {
  const all = ids(tasks)
  return {
    run: () => bulkDelete(all),
    undo: () => bulkRestore(all),
    message: `Deleted ${tasksOf(all.length)}`,
    changed: all.length,
  }
}

/**
 * Run a plan. On success: refresh and toast with Undo (which undoes, then refreshes).
 * Resolves true on success, false after a failure toast.
 */
export async function runPlan(plan: BulkPlan): Promise<boolean> {
  if (plan.changed === 0) {
    showToast({ message: plan.message })
    return true
  }
  try {
    await plan.run()
  } catch {
    showToast({ message: "Couldn't update the tasks. Try again." })
    return false
  }
  showToast({
    message: plan.message,
    actionLabel: 'Undo',
    onAction: () => {
      void (async () => {
        try {
          await plan.undo()
        } catch (err) {
          showToast({ message: `Couldn't undo: ${err instanceof Error ? err.message : String(err)}` })
          return
        }
        void refresh()
      })()
    },
  })
  void refresh()
  return true
}
