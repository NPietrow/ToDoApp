// Grid "Tidy": done tasks ticked up to the last tidy fold into a "done" line in their cell.
import { patchSettings } from './api'
import { localDateOf } from './dates'
import { app } from './state.svelte'
import { showToast } from './toast.svelte'
import type { Task, TaskType } from './types'
import { ui } from './ui.svelte'

export const cellKey = (projectId: string, taskType: TaskType): string => `${projectId}:${taskType}`

/**
 * A done task folds if it was completed in a whole second strictly before today's tidy second.
 * The server stores completion times to the second, so anything ticked in the tidy's own second
 * stays in place: that errs towards nothing moving unasked. Older tidies fold nothing.
 */
export function isFolded(t: Task, tidiedAt: string | null, today: string): boolean {
  if (t.status !== 'done' || !t.completed_at || !tidiedAt) return false
  if (localDateOf(tidiedAt) !== today) return false
  return Math.floor(Date.parse(t.completed_at) / 1000) < Math.floor(Date.parse(tidiedAt) / 1000)
}

/** Splits an already filtered and ordered cell into what stays in place and what folds. */
export function splitCell(
  tasks: Task[],
  tidiedAt: string | null,
  today: string,
): { inPlace: Task[]; folded: Task[] } {
  const inPlace: Task[] = []
  const folded: Task[] = []
  for (const t of tasks) (isFolded(t, tidiedAt, today) ? folded : inPlace).push(t)
  return { inPlace, folded }
}

/** Saved in settings, applied at once, reverted if the save fails. Writes no task file. */
export async function tidyNow(now: Date = new Date()): Promise<void> {
  const prev = app.settings.tidied_at
  const tidied_at = now.toISOString()
  app.settings.tidied_at = tidied_at
  ui.openFolds = []
  try {
    await patchSettings({ tidied_at })
  } catch {
    app.settings.tidied_at = prev
    showToast({ message: 'Could not tidy the board. Try again.' })
  }
}

export function toggleFold(key: string): void {
  ui.openFolds = ui.openFolds.includes(key) ? ui.openFolds.filter((k) => k !== key) : [...ui.openFolds, key]
}
