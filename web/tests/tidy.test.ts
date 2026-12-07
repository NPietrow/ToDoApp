import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../src/lib/api'
import { app } from '../src/lib/state.svelte'
import { cellKey, isFolded, splitCell, tidyNow, toggleFold } from '../src/lib/tidy'
import { clearToast, toast } from '../src/lib/toast.svelte'
import type { Settings, Task } from '../src/lib/types'
import { ui } from '../src/lib/ui.svelte'
import { resetApp } from './fixtures'

// Built from local Date parts, so the tests hold in any time zone.
const TODAY = '2026-12-07'
const TIDY = new Date(2026, 11, 7, 14, 0).toISOString() // 14:00 local, as 'YYYY-MM-DDTHH:MM:SS.000Z'
const at = (h: number, m = 0, s = 0, ms = 0) => new Date(2026, 11, 7, h, m, s, ms).toISOString()
const done = (id: string, completed_at: string) => ({ id, status: 'done', completed_at }) as Task
const open = (id: string) => ({ id, status: 'in_progress', completed_at: null }) as Task

beforeEach(() => {
  resetApp()
  ui.openFolds = []
})
afterEach(() => {
  vi.restoreAllMocks()
  clearToast()
})

test('done in a second before the tidy folds; its own second and later stay in place', () => {
  expect(isFolded(done('a', at(13, 59, 59, 999)), TIDY, TODAY)).toBe(true)
  // One second before, written with a +00:00 offset instead of Z.
  expect(isFolded(done('b', at(13, 59, 59).replace('.000Z', '+00:00')), TIDY, TODAY)).toBe(true)
  // Ticked in the same second as the tidy: the same instant, and a later millisecond.
  expect(isFolded(done('c', TIDY), TIDY, TODAY)).toBe(false)
  expect(isFolded(done('d', at(14, 0, 0, 1)), TIDY, TODAY)).toBe(false)
  // Just after, in a later second.
  expect(isFolded(done('e', at(14, 0, 1)), TIDY, TODAY)).toBe(false)
})
test('open tasks never fold', () => expect(isFolded(open('a'), TIDY, TODAY)).toBe(false))
test('no tidy, or a tidy from an earlier day, folds nothing', () => {
  expect(isFolded(done('a', at(9)), null, TODAY)).toBe(false)
  const yesterdayTidy = new Date(2026, 11, 6, 18, 0).toISOString()
  const yesterdayDone = new Date(2026, 11, 6, 9, 0).toISOString()
  expect(isFolded(done('a', yesterdayDone), yesterdayTidy, TODAY)).toBe(false)
})
test('older done tasks (Show completed) fold with today\'s', () =>
  expect(isFolded(done('a', new Date(2026, 11, 1, 9, 0).toISOString()), TIDY, TODAY)).toBe(true))
test('re-ticking after the tidy stays in place', () =>
  expect(isFolded(done('a', at(15)), TIDY, TODAY)).toBe(false))
test('splitCell keeps order within each group', () => {
  const r = splitCell([done('d1', at(9)), open('o1'), done('d2', at(10)), open('o2')], TIDY, TODAY)
  expect(r.inPlace.map((t) => t.id)).toEqual(['o1', 'o2'])
  expect(r.folded.map((t) => t.id)).toEqual(['d1', 'd2'])
})
test('cellKey joins project and task type', () => expect(cellKey('p1', 'urgent')).toBe('p1:urgent'))
test('tidyNow saves the time and closes every fold', async () => {
  const spy = vi.spyOn(api, 'patchSettings').mockResolvedValue({} as Settings)
  ui.openFolds = ['p1:urgent']
  await tidyNow(new Date(TIDY))
  expect(spy).toHaveBeenCalledWith({ tidied_at: TIDY })
  expect(app.settings.tidied_at).toBe(TIDY)
  expect(ui.openFolds).toEqual([])
})
test('a failed tidy save restores the old value and says so', async () => {
  vi.spyOn(api, 'patchSettings').mockRejectedValue(new Error('down'))
  app.settings.tidied_at = null
  await tidyNow(new Date(TIDY))
  expect(app.settings.tidied_at).toBeNull()
  expect(toast.current?.message).toBe('Could not tidy the board. Try again.')
})
test('toggleFold opens and closes one cell', () => {
  toggleFold('p1:urgent')
  expect(ui.openFolds).toEqual(['p1:urgent'])
  toggleFold('p1:urgent')
  expect(ui.openFolds).toEqual([])
})
