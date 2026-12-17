<script lang="ts">
  // The Table view: one table of the open tasks (and recent done ones with Show completed), with
  // the filter row above it. While any row is selected the bulk bar takes the filter row's place.
  // Esc closes an open popover first, then clears the selection.
  import { untrack } from 'svelte'
  import { colourOf } from '../lib/palette'
  import { app } from '../lib/state.svelte'
  import {
    clickBox,
    clickHeader,
    headerState,
    nextSort,
    prune,
    sortRows,
    tableRows,
    type SortKey,
  } from '../lib/table'
  import { clearSelection, table, tablePopover } from '../lib/tableState.svelte'
  import { STATUS_LABELS, TASK_TYPES, type Task } from '../lib/types'
  import { ui } from '../lib/ui.svelte'
  import BulkBar from './BulkBar.svelte'
  import DueChip from './DueChip.svelte'
  import TableFilters from './TableFilters.svelte'

  const COLUMNS: { key: SortKey; label: string }[] = [
    { key: 'title', label: 'Title' },
    { key: 'project', label: 'Project' },
    { key: 'task_type', label: 'Task type' },
    { key: 'status', label: 'Status' },
    { key: 'due', label: 'Due' },
    { key: 'today', label: 'Today' },
  ]
  const TYPE_LABELS = new Map(TASK_TYPES.map((t) => [t.key, t.label]))

  const rows = $derived(
    sortRows(tableRows(app.tasks, app.projects, table.filters, app.today), table.sort, app.projects, app.today),
  )
  const visible = $derived(rows.map((t) => t.id))
  const projects = $derived(new Map(app.projects.map((p) => [p.id, p])))
  const selected = $derived(rows.filter((t) => table.selection.ids.includes(t.id)))
  const selecting = $derived(table.selection.ids.length > 0)
  const header = $derived(headerState(table.selection, visible))

  // Rows that went (filtered out, deleted, done elsewhere) leave the selection too.
  $effect(() => {
    const next = prune(table.selection, visible)
    if (next.ids.length !== table.selection.ids.length || next.anchor !== table.selection.anchor) {
      table.selection = next
    }
  })

  // A popover belongs to the row (filters or bar) it was opened from, and to this view.
  $effect(() => {
    void selecting
    void ui.view
    untrack(() => (tablePopover.open = null))
  })

  function onBox(e: MouseEvent, id: string) {
    table.selection = clickBox(table.selection, visible, id, e.shiftKey)
  }

  const isToday = (t: Task) => t.planned_for === app.today && t.status !== 'done'

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (ui.view !== 'table' || ui.openTaskId || ui.modal || ui.contextMenu) return
    const open = tablePopover.open
    if (open) {
      e.preventDefault()
      tablePopover.open = null
      document.querySelector<HTMLElement>(`[data-pop="${open}"] > button`)?.focus()
      return
    }
    if (table.selection.ids.length === 0) return
    e.preventDefault()
    clearSelection()
  }

  function onmousedown(e: MouseEvent) {
    const open = tablePopover.open
    if (!open) return
    const host = document.querySelector(`[data-pop="${open}"]`)
    if (host && host.contains(e.target as Node)) return
    tablePopover.open = null
  }
</script>

<svelte:window {onkeydown} {onmousedown} />

<section class="table-wrap" aria-label="Table">
  <div class="bar-slot">
    {#if selecting}<BulkBar {selected} />{:else}<TableFilters />{/if}
  </div>

  <table class="tt">
    <thead>
      <tr>
        <th scope="col" class="c-sel">
          <button type="button" class="sq" class:on={header === 'all'} class:part={header === 'some'}
            role="checkbox" aria-checked={header === 'all' ? 'true' : header === 'some' ? 'mixed' : 'false'}
            aria-label="Select all visible tasks" disabled={visible.length === 0}
            onclick={() => (table.selection = clickHeader(table.selection, visible))}
          ></button>
        </th>
        {#each COLUMNS as col (col.key)}
          {@const on = table.sort.key === col.key}
          <th scope="col" class:sorted={on}
            aria-sort={on ? (table.sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
            <button type="button" class="sort" onclick={() => (table.sort = nextSort(table.sort, col.key))}
              >{col.label}{#if on}{' '}<span aria-hidden="true">{table.sort.dir === 'asc' ? '▲' : '▼'}</span>{/if}</button
            >
          </th>
        {/each}
        <th scope="col" class="c-open" aria-label="Open"></th>
      </tr>
    </thead>
    <tbody>
      {#each rows as task (task.id)}
        {@const sel = table.selection.ids.includes(task.id)}
        {@const project = task.project_id === null ? undefined : projects.get(task.project_id)}
        <tr data-id={task.id} class:sel class:done={task.status === 'done'}>
          <td class="c-sel">
            <button type="button" class="sq" class:on={sel} role="checkbox" aria-checked={sel}
              aria-label={`Select "${task.title}"`}
              onmousedown={(e) => {
                // Shift+click would otherwise select the text between the two rows.
                if (e.shiftKey) e.preventDefault()
              }}
              onclick={(e) => onBox(e, task.id)}
            ></button>
          </td>
          <td class="c-title">{task.title}</td>
          <td class="c-project">
            {#if project}
              <span class="pj"><span class="dot" style:background={colourOf(project.colour).accent}></span
                >{project.name}</span>
            {:else}<span class="muted">Unsorted</span>{/if}
          </td>
          <td class="c-type">{TYPE_LABELS.get(task.task_type) ?? ''}</td>
          <td class="c-status"><span class="st" data-status={task.status}>{STATUS_LABELS[task.status]}</span></td>
          <td class="c-due">
            {#if task.due_date}<DueChip due={task.due_date} done={task.status === 'done'} />{/if}
          </td>
          <td class="c-today">
            {#if isToday(task)}<span class="star" role="img" aria-label="On today's list">★</span>{/if}
          </td>
          <td class="c-open">
            <button type="button" class="open" data-task-id={task.id} aria-label={`Open "${task.title}"`}
              title="Open" onclick={() => (ui.openTaskId = task.id)}>↗</button
            >
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if rows.length === 0}<p class="empty">No tasks match.</p>{/if}
</section>

<style>
  .table-wrap {
    box-sizing: border-box;
    padding: 4px 16px 32px;
  }
  .bar-slot {
    min-height: 34px;
    margin-bottom: 8px;
  }
  .tt {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    background: #fff;
    border-radius: 8px;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
  }
  th {
    padding: 6px 8px;
    border-bottom: 1px solid #e6e4df;
    text-align: left;
    white-space: nowrap;
  }
  .sort {
    padding: 0;
    border: 0;
    background: none;
    color: #7d7d7d;
    font: inherit;
    font-size: 0.92em;
    font-weight: 600;
    cursor: pointer;
  }
  th.sorted .sort,
  .sort:hover {
    color: var(--text);
  }
  td {
    padding: 5px 8px;
    border-bottom: 1px solid #f0eee9;
    vertical-align: middle;
    white-space: nowrap;
  }
  tbody tr:last-child td {
    border-bottom: 0;
  }
  .c-sel {
    width: 14px;
  }
  .c-title {
    width: 42%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  tr.sel td {
    background: #eef3fb;
  }
  tr.done .c-title {
    color: #aaa;
    text-decoration: line-through;
  }
  .sq {
    display: block;
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    padding: 0;
    border: 1.5px solid #999;
    border-radius: 3px;
    background: #fff;
    color: #fff;
    font-size: 10px;
    line-height: 11px;
    cursor: pointer;
  }
  .sq:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .sq.on,
  .sq.part {
    background: #3b6fb6;
    border-color: #3b6fb6;
  }
  .sq.on::after {
    content: '✓';
  }
  .sq.part::after {
    content: '–';
  }
  .pj {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .muted {
    color: #a3a3a3;
  }
  .st {
    padding: 1px 6px;
    border-radius: 4px;
    background: #f0eee9;
    color: #555;
    font-size: 0.88em;
  }
  .st[data-status='in_progress'] {
    background: #e4eff8;
    color: #2e5f8a;
  }
  .st[data-status='blocked'] {
    background: var(--blocked-bg);
    color: var(--blocked-fg);
  }
  .st[data-status='done'] {
    background: none;
    color: #aaa;
  }
  .star {
    color: #d9a21b;
  }
  .c-open {
    width: 14px;
  }
  .open {
    padding: 0;
    border: 0;
    background: none;
    color: #aaa;
    font: inherit;
    cursor: pointer;
  }
  .open:hover {
    color: var(--text);
  }
  .empty {
    margin: 16px 0;
    color: #a3a3a3;
    text-align: center;
  }
</style>
