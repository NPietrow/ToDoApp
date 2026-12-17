import '@testing-library/jest-dom/vitest'
import '@testing-library/svelte/vitest'
import { render, screen, waitFor, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../src/App.svelte'
import bulkBarSource from '../src/components/BulkBar.svelte?raw'
import tableFiltersSource from '../src/components/TableFilters.svelte?raw'
import tableViewSource from '../src/components/TableView.svelte?raw'
import * as api from '../src/lib/api'
import { app, refresh } from '../src/lib/state.svelte'
import { resetTable, table } from '../src/lib/tableState.svelte'
import { clearToast } from '../src/lib/toast.svelte'
import type { AppState, Task } from '../src/lib/types'
import { ui } from '../src/lib/ui.svelte'
import { fixtureState, makeProject, makeTask, resetApp, TODAY, YESTERDAY_ISO } from './fixtures'

class FakeEventSource {
  close = vi.fn()
  addEventListener() {}
}

let user: ReturnType<typeof userEvent.setup>
let served: AppState
let getState: ReturnType<typeof vi.spyOn>

const PROJECTS = [
  makeProject({ id: 'p1', name: 'Twin Pilot', colour: 'sage', position: 0 }),
  makeProject({ id: 'p2', name: 'Data Platform', colour: 'lavender', position: 1 }),
]

/** Three open Twin Pilot tasks: due later, undated, due sooner. */
const three = () => [
  makeTask({ id: 'a', title: 'Alpha', due_date: '2026-11-20' }),
  makeTask({ id: 'b', title: 'Bravo' }),
  makeTask({ id: 'c', title: 'Charlie', due_date: '2026-11-14' }),
]

/** Render App with `tasks` on the board; the mocked server serves the same. */
async function renderApp(tasks: Task[] = three(), view: 'table' | 'grid' = 'table') {
  served = { ...fixtureState(), projects: structuredClone(PROJECTS), tasks }
  app.tasks = structuredClone(served.tasks)
  app.projects = structuredClone(served.projects)
  ui.view = view
  const result = render(App)
  await waitFor(() => expect(getState).toHaveBeenCalled())
  await tick()
  return result
}

const tableEl = () => screen.getByRole('table')
const ids = () => [...tableEl().querySelectorAll<HTMLElement>('tbody tr')].map((r) => r.dataset.id)
const rowOf = (title: string) => within(tableEl()).getByText(title).closest('tr')!
const box = (title: string) => screen.getByRole('checkbox', { name: `Select "${title}"` })
const headerBox = () => screen.getByRole('checkbox', { name: 'Select all visible tasks' })
const filterInput = () => screen.queryByRole('textbox', { name: 'Filter tasks' })
const bar = () => screen.getByRole('toolbar', { name: 'Selected tasks' })

async function shiftClick(el: HTMLElement) {
  await user.keyboard('{Shift>}')
  await user.click(el)
  await user.keyboard('{/Shift}')
}

beforeEach(() => {
  resetApp()
  resetTable()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 13, 10, 0))
  vi.stubGlobal('EventSource', FakeEventSource)
  getState = vi.spyOn(api, 'getState').mockImplementation(async () => structuredClone(served))
  ui.view = 'grid'
  ui.picking = false
  ui.openTaskId = null
  ui.contextMenu = null
  ui.modal = null
  user = userEvent.setup()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  clearToast()
})

describe('Table view', () => {
  test('the Table tab is enabled and shows rows by due date, undated last', async () => {
    await renderApp(three(), 'grid')
    const tab = screen.getByRole('button', { name: 'Table' })
    expect(tab).toBeEnabled()
    await user.click(tab)
    expect(ui.view).toBe('table')
    expect(tab).toHaveAttribute('aria-current', 'page')
    expect(ids()).toEqual(['c', 'a', 'b'])
    const heads = within(tableEl()).getAllByRole('columnheader').map((h) => h.textContent?.trim())
    expect(heads).toEqual(['', 'Title', 'Project', 'Task type', 'Status', 'Due ▲', 'Today', ''])
    expect(within(tableEl()).getByRole('columnheader', { name: /Due/ })).toHaveAttribute('aria-sort', 'ascending')
    // Grid-only controls stay on the Grid.
    for (const name of ['Expand all', 'Collapse all', 'Tidy', 'Show completed']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    for (const name of ['Kanban', 'Stats']) expect(screen.getByRole('button', { name })).toBeDisabled()
  })

  test('cells show project, task type, status, due chip and today star', async () => {
    await renderApp([
      makeTask({ id: 'x', title: 'Loose end', project_id: null, task_type: 'quick', status: 'blocked',
        planned_for: TODAY, due_date: '2026-11-12' }),
    ])
    const row = within(rowOf('Loose end'))
    expect(row.getByText('Unsorted')).toBeInTheDocument()
    expect(row.getByText('Quick')).toBeInTheDocument()
    expect(row.getByText('Blocked')).toBeInTheDocument()
    expect(rowOf('Loose end').querySelector('.due')).toHaveAttribute('data-due', 'overdue')
    expect(row.getByRole('button', { name: 'Remove "Loose end" from today' })).toBeInTheDocument()
  })

  test('clicking the Due header flips to ▼, and undated rows stay last', async () => {
    await renderApp()
    await user.click(within(tableEl()).getByRole('button', { name: /Due/ }))
    expect(within(tableEl()).getByRole('columnheader', { name: /Due/ })).toHaveTextContent('Due ▼')
    expect(ids()).toEqual(['a', 'c', 'b'])
  })

  test('ticking a box swaps the filter row for the bar; Clear brings it back', async () => {
    await renderApp()
    expect(filterInput()).toBeInTheDocument()
    await user.click(box('Alpha'))
    expect(filterInput()).toBeNull()
    expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
    for (const name of ['Set due date', 'Set status', 'Add to today', 'Mark done', 'Delete', 'Clear']) {
      expect(within(bar()).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(rowOf('Alpha')).toHaveClass('sel')
    expect(box('Alpha')).toHaveAttribute('aria-checked', 'true')
    expect(headerBox()).toHaveAttribute('aria-checked', 'mixed')
    await user.click(within(bar()).getByRole('button', { name: 'Clear' }))
    expect(filterInput()).toBeInTheDocument()
    expect(rowOf('Alpha')).not.toHaveClass('sel')
    expect(headerBox()).toHaveAttribute('aria-checked', 'false')
  })

  test('Shift+click selects a range', async () => {
    await renderApp()
    await user.click(box('Charlie'))
    await shiftClick(box('Bravo'))
    expect(table.selection.ids.sort()).toEqual(['a', 'b', 'c'])
    expect(within(bar()).getByText('3 selected')).toBeInTheDocument()
    expect(headerBox()).toHaveAttribute('aria-checked', 'true')
  })

  test('with the Projects filter on one project, the header box selects only its rows', async () => {
    await renderApp([
      ...three(),
      makeTask({ id: 'd', title: 'Delta', project_id: 'p2' }),
      makeTask({ id: 'u', title: 'Untidy', project_id: null }),
    ])
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    const pop = screen.getByRole('group', { name: 'Projects' })
    await user.click(within(pop).getByRole('checkbox', { name: 'Data Platform' }))
    await user.click(within(pop).getByRole('checkbox', { name: 'Unsorted' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Projects' })).toBeNull()
    expect(ids()).toEqual(['c', 'a', 'b'])
    await user.click(headerBox())
    expect(table.selection.ids.sort()).toEqual(['a', 'b', 'c'])
    expect(within(bar()).getByText('3 selected')).toBeInTheDocument()
  })

  test('a filter popover closes on an outside click, and Done is listed only with Show completed', async () => {
    await renderApp()
    await user.click(screen.getByRole('button', { name: 'Statuses' }))
    let pop = screen.getByRole('group', { name: 'Statuses' })
    expect(within(pop).queryByRole('checkbox', { name: 'Done' })).toBeNull()
    await user.click(within(tableEl()).getByText('Alpha'))
    expect(screen.queryByRole('group', { name: 'Statuses' })).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Show completed' }))
    await user.click(screen.getByRole('button', { name: 'Statuses' }))
    pop = screen.getByRole('group', { name: 'Statuses' })
    expect(within(pop).getByRole('checkbox', { name: 'Done' })).toBeChecked()
  })

  test('the text filter narrows the rows', async () => {
    await renderApp()
    await user.type(filterInput()!, 'char')
    expect(ids()).toEqual(['c'])
  })

  test('Mark done sends only the open selected tasks, and Undo reopens them', async () => {
    const done = vi.spyOn(api, 'bulkDone').mockResolvedValue([])
    await renderApp([
      makeTask({ id: 'a', title: 'Alpha' }),
      makeTask({ id: 'z', title: 'Zulu', status: 'done', completed_at: YESTERDAY_ISO }),
    ])
    await user.click(screen.getByRole('checkbox', { name: 'Show completed' }))
    expect(rowOf('Zulu')).toHaveClass('done')
    expect(within(rowOf('Zulu')).getByText('Done')).toBeInTheDocument()
    await user.click(box('Alpha'))
    await user.click(box('Zulu'))
    await user.click(within(bar()).getByRole('button', { name: 'Mark done' }))
    expect(done).toHaveBeenCalledWith(['a'], true)
    const toast = await screen.findByRole('status')
    expect(toast).toHaveTextContent('Marked 1 task done')
    await waitFor(() => expect(table.selection.ids).toEqual([]))
    expect(filterInput()).toBeInTheDocument()
    await user.click(within(toast).getByRole('button', { name: 'Undo' }))
    expect(done).toHaveBeenLastCalledWith(['a'], false)
  })

  test('after a bulk action focus moves to the header select box', async () => {
    vi.spyOn(api, 'bulkDone').mockResolvedValue([])
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(within(bar()).getByRole('button', { name: 'Mark done' }))
    await waitFor(() => expect(table.selection.ids).toEqual([]))
    await waitFor(() => expect(headerBox()).toHaveFocus())
  })

  test('Delete calls bulkDelete, and Undo restores', async () => {
    const del = vi.spyOn(api, 'bulkDelete').mockResolvedValue(undefined)
    const restore = vi.spyOn(api, 'bulkRestore').mockResolvedValue([])
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(box('Charlie'))
    await user.click(within(bar()).getByRole('button', { name: 'Delete' }))
    expect(del).toHaveBeenCalledWith(['c', 'a'])
    const toast = await screen.findByRole('status')
    expect(toast).toHaveTextContent('Deleted 2 tasks')
    await user.click(within(toast).getByRole('button', { name: 'Undo' }))
    expect(restore).toHaveBeenCalledWith(['c', 'a'])
  })

  test('Add to today sends the tasks in row order', async () => {
    const update = vi.spyOn(api, 'bulkUpdate').mockResolvedValue([])
    await renderApp()
    await user.click(box('Bravo'))
    await user.click(box('Charlie'))
    await user.click(box('Alpha'))
    await user.click(within(bar()).getByRole('button', { name: 'Add to today' }))
    expect(update).toHaveBeenCalledWith([
      { id: 'c', changes: { planned_for: TODAY } },
      { id: 'a', changes: { planned_for: TODAY } },
      { id: 'b', changes: { planned_for: TODAY } },
    ])
    expect(await screen.findByRole('status')).toHaveTextContent('Added 3 tasks to today')
  })

  test('Set status opens a menu of the three statuses; Esc closes it and keeps the selection', async () => {
    const update = vi.spyOn(api, 'bulkUpdate').mockResolvedValue([])
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(within(bar()).getByRole('button', { name: 'Set status' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'Not started', 'In progress', 'Blocked',
    ])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(table.selection.ids).toEqual(['a'])
    await user.click(within(bar()).getByRole('button', { name: 'Set status' }))
    await user.click(screen.getByRole('menuitem', { name: 'Blocked' }))
    expect(update).toHaveBeenCalledWith([{ id: 'a', changes: { status: 'blocked' } }])
    expect(await screen.findByRole('status')).toHaveTextContent('Set status on 1 task')
  })

  test('Set due date opens the date picker and sets the picked day', async () => {
    const update = vi.spyOn(api, 'bulkUpdate').mockResolvedValue([])
    await renderApp()
    await user.click(box('Bravo'))
    await user.click(within(bar()).getByRole('button', { name: 'Set due date' }))
    await user.click(screen.getByRole('button', { name: '2026-11-18' }))
    expect(update).toHaveBeenCalledWith([{ id: 'b', changes: { due_date: '2026-11-18' } }])
    expect(await screen.findByRole('status')).toHaveTextContent('Set due date on 1 task')
  })

  test('a refresh that removes a selected task drops it from the count', async () => {
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(box('Bravo'))
    expect(within(bar()).getByText('2 selected')).toBeInTheDocument()
    served.tasks = served.tasks.filter((t) => t.id !== 'b')
    await refresh()
    await tick()
    expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
    expect(table.selection.ids).toEqual(['a'])
  })

  test('a failed bulk call keeps the selection', async () => {
    vi.spyOn(api, 'bulkDone').mockRejectedValue(new api.ApiError(500, 'disk full'))
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(within(bar()).getByRole('button', { name: 'Mark done' }))
    expect(await screen.findByText("Couldn't update the tasks. Try again.")).toBeInTheDocument()
    expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
  })

  test('↗ opens the task pop-up', async () => {
    await renderApp()
    await user.click(within(rowOf('Alpha')).getByRole('button', { name: 'Open "Alpha"' }))
    expect(ui.openTaskId).toBe('a')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(within(rowOf('Alpha')).getByRole('button', { name: 'Open "Alpha"' })).toHaveFocus()
  })

  test('Esc clears the selection on the Table, and does nothing on the Grid', async () => {
    await renderApp()
    await user.click(box('Alpha'))
    await user.keyboard('{Escape}')
    expect(table.selection.ids).toEqual([])
    expect(filterInput()).toBeInTheDocument()

    await user.click(box('Alpha'))
    await user.click(screen.getByRole('button', { name: 'Grid' }))
    // Mounted only while showing; the selection lives on in module state.
    expect(document.querySelector('.tt')).toBeNull()
    await user.keyboard('{Escape}')
    expect(table.selection.ids).toEqual(['a'])
    await user.click(screen.getByRole('button', { name: 'Table' }))
    expect(within(bar()).getByText('1 selected')).toBeInTheDocument()
  })

  test('Esc with the task pop-up open leaves the selection alone', async () => {
    await renderApp()
    await user.click(box('Alpha'))
    await user.click(within(rowOf('Bravo')).getByRole('button', { name: 'Open "Bravo"' }))
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(table.selection.ids).toEqual(['a'])
  })

  describe('editing a cell', () => {
    const titleCell = (t: string) => rowOf(t).querySelector<HTMLElement>('.c-title')!

    test('double-clicking a title, typing and pressing Enter saves it', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'New' }))
      await renderApp()
      await user.dblClick(titleCell('Bravo'))
      const input = screen.getByRole('textbox', { name: 'Title of "Bravo"' })
      expect(input).toHaveFocus()
      await user.keyboard('New{Enter}')
      expect(patch).toHaveBeenCalledWith('b', { title: 'New' })
      expect(screen.queryByRole('textbox', { name: /Title of/ })).toBeNull()
    })

    test('blur saves the title', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'Via blur' }))
      await renderApp()
      await user.dblClick(titleCell('Bravo'))
      await user.keyboard('Via blur')
      await user.click(document.body)
      expect(patch).toHaveBeenCalledWith('b', { title: 'Via blur' })
    })

    test('Esc cancels the edit, calls nothing and keeps the selection', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.click(box('Alpha'))
      await user.dblClick(titleCell('Bravo'))
      await user.keyboard('Changed{Escape}')
      expect(patch).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox', { name: /Title of/ })).toBeNull()
      expect(titleCell('Bravo')).toHaveTextContent('Bravo')
      expect(table.selection.ids).toEqual(['a'])
    })

    test('an empty title is not sent and the cell reverts', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.dblClick(titleCell('Bravo'))
      await user.keyboard('{Control>}a{/Control}{Backspace}  {Enter}')
      expect(patch).not.toHaveBeenCalled()
      expect(titleCell('Bravo')).toHaveTextContent('Bravo')
    })

    test('the Project select saves a project, and Unsorted sends null', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-project')!)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Project of "Bravo"' }), 'p2')
      expect(patch).toHaveBeenCalledWith('b', { project_id: 'p2' })
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-project')!)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Project of "Bravo"' }), '')
      expect(patch).toHaveBeenLastCalledWith('b', { project_id: null })
    })

    test('the Project list puts Unsorted last', async () => {
      await renderApp()
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-project')!)
      const sel = screen.getByRole('combobox', { name: 'Project of "Bravo"' })
      expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Twin Pilot', 'Data Platform', 'Unsorted',
      ])
    })

    test('double-clicking a select cell opens its list', async () => {
      const picker = vi.fn()
      const original = HTMLSelectElement.prototype.showPicker
      HTMLSelectElement.prototype.showPicker = picker
      try {
        await renderApp()
        for (const col of ['.c-project', '.c-type', '.c-status']) {
          picker.mockClear()
          await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>(col)!)
          expect(picker).toHaveBeenCalledTimes(1)
          await user.keyboard('{Escape}')
        }
      } finally {
        HTMLSelectElement.prototype.showPicker = original
      }
    })

    test('a half-typed title saves when you click a view tab', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'Half typed' }))
      await renderApp()
      await user.dblClick(titleCell('Bravo'))
      await user.keyboard('Half typed')
      await user.click(screen.getByRole('button', { name: 'Grid' }))
      expect(patch).toHaveBeenCalledWith('b', { title: 'Half typed' })
      expect(ui.view).toBe('grid')
    })

    test('the Task type select saves', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-type')!)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Task type of "Bravo"' }), 'urgent')
      expect(patch).toHaveBeenCalledWith('b', { task_type: 'urgent' })
    })

    test('Status offers the three open statuses, and is not editable on a done row', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp([
        makeTask({ id: 'b', title: 'Bravo' }),
        makeTask({ id: 'd', title: 'Delta', status: 'done', completed_at: '2026-11-13T09:00:00Z' }),
      ])
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-status')!)
      const sel = screen.getByRole('combobox', { name: 'Status of "Bravo"' })
      expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Not started', 'In progress', 'Blocked',
      ])
      await user.selectOptions(sel, 'blocked')
      expect(patch).toHaveBeenCalledWith('b', { status: 'blocked' })

      table.filters.showCompleted = true
      await tick()
      await user.dblClick(rowOf('Delta').querySelector<HTMLElement>('.c-status')!)
      expect(screen.queryByRole('combobox', { name: /Status of/ })).toBeNull()
    })

    test('Due opens the date picker, and picking a day saves it', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-due')!)
      await user.click(screen.getByRole('button', { name: '2026-11-18' }))
      expect(patch).toHaveBeenCalledWith('b', { due_date: '2026-11-18' })
    })

    test('Esc closes an open date picker first and keeps the selection', async () => {
      await renderApp()
      await user.click(box('Alpha'))
      await user.dblClick(rowOf('Bravo').querySelector<HTMLElement>('.c-due')!)
      expect(screen.getByRole('grid')).toBeInTheDocument()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('grid')).toBeNull()
      expect(table.selection.ids).toEqual(['a'])
    })

    test('a failed save toasts and the cell reverts', async () => {
      vi.spyOn(api, 'patchTask').mockRejectedValue(new Error('disk full'))
      await renderApp()
      await user.dblClick(titleCell('Bravo'))
      await user.keyboard('New{Enter}')
      expect(await screen.findByRole('status')).toHaveTextContent("Couldn't update task: disk full")
      expect(titleCell('Bravo')).toHaveTextContent('Bravo')
    })

    test('double-clicking a cell does not change the selection', async () => {
      await renderApp()
      await user.click(box('Alpha'))
      await user.dblClick(titleCell('Bravo'))
      expect(table.selection.ids).toEqual(['a'])
      await user.keyboard('{Escape}')
      await user.dblClick(titleCell('Charlie'))
      expect(table.selection.ids).toEqual(['a'])
    })
  })

  describe('the Today star', () => {
    test('a click adds the task to today, and a starred task is removed', async () => {
      const patch = vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp([
        makeTask({ id: 'b', title: 'Bravo' }),
        makeTask({ id: 'x', title: 'Xray', planned_for: TODAY }),
        makeTask({ id: 'd', title: 'Delta', status: 'done', completed_at: '2026-11-13T09:00:00Z' }),
      ])
      await user.click(screen.getByRole('button', { name: 'Add "Bravo" to today' }))
      expect(patch).toHaveBeenCalledWith('b', { planned_for: TODAY })
      await user.click(screen.getByRole('button', { name: 'Remove "Xray" from today' }))
      expect(patch).toHaveBeenCalledWith('x', { planned_for: null })
      expect(screen.queryByRole('button', { name: /"Delta" (to|from) today/ })).toBeNull()
    })

    test('clicking the star does not select the row', async () => {
      vi.spyOn(api, 'patchTask').mockResolvedValue(makeTask({ id: 'b', title: 'x' }))
      await renderApp()
      await user.click(screen.getByRole('button', { name: 'Add "Bravo" to today' }))
      expect(table.selection.ids).toEqual([])
    })
  })

  test('nothing in the Table sets overflow or animates', () => {
    for (const source of [tableViewSource, bulkBarSource, tableFiltersSource]) {
      const css = source.slice(source.indexOf('<style>'))
      expect(css).not.toMatch(/overflow(-x|-y)?\s*:\s*(auto|scroll)/)
      expect(css).not.toMatch(/transition|animation/)
    }
  })
})
