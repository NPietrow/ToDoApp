// The Table view's sort, filters and selection. Module state: it survives a trip to another view
// and resets when the page reloads.
import { DEFAULT_FILTERS, DEFAULT_SORT, type Selection, type SortState, type TableFilters } from './table'

const fresh = () => ({
  sort: { ...DEFAULT_SORT } as SortState,
  filters: structuredClone(DEFAULT_FILTERS) as TableFilters,
  selection: { ids: [], anchor: null } as Selection,
})

export const table: { sort: SortState; filters: TableFilters; selection: Selection } = $state(fresh())

/** Which Table popover or menu is open (a filter checklist, the date picker, the status menu). */
export type TablePopover = 'projects' | 'types' | 'statuses' | 'due' | 'status'
export const tablePopover: { open: TablePopover | null } = $state({ open: null })

export function clearSelection(): void {
  table.selection = { ids: [], anchor: null }
}

/** Back to the state a reload gives. For tests. */
export function resetTable(): void {
  Object.assign(table, fresh())
  tablePopover.open = null
}
