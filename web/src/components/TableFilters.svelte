<script lang="ts">
  // The Table's filter row: text, three checklist dropdowns and Show completed. A ticked box means
  // shown; the filters store what is hidden, so a new project shows up without anyone ticking it.
  import { activeProjects } from '../lib/state.svelte'
  import { UNSORTED } from '../lib/table'
  import { table, tablePopover, type TablePopover } from '../lib/tableState.svelte'
  import { STATUS_LABELS, TASK_TYPES, type Status, type TaskType } from '../lib/types'

  type Field = 'hiddenProjects' | 'hiddenTypes' | 'hiddenStatuses'
  interface Menu {
    key: TablePopover
    label: string
    field: Field
    items: { key: string; label: string }[]
  }

  const STATUSES: Status[] = ['not_started', 'in_progress', 'blocked', 'done']

  const menus: Menu[] = $derived([
    {
      key: 'projects',
      label: 'Projects',
      field: 'hiddenProjects',
      items: [...activeProjects().map((p) => ({ key: p.id, label: p.name })), { key: UNSORTED, label: 'Unsorted' }],
    },
    { key: 'types', label: 'Task types', field: 'hiddenTypes', items: [...TASK_TYPES] },
    {
      key: 'statuses',
      label: 'Statuses',
      field: 'hiddenStatuses',
      items: STATUSES.filter((s) => s !== 'done' || table.filters.showCompleted).map((s) => ({
        key: s,
        label: STATUS_LABELS[s],
      })),
    },
  ])

  const hidden = (field: Field) => table.filters[field] as string[]

  function toggle(field: Field, key: string) {
    const list = hidden(field)
    const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]
    if (field === 'hiddenTypes') table.filters.hiddenTypes = next as TaskType[]
    else if (field === 'hiddenStatuses') table.filters.hiddenStatuses = next as Status[]
    else table.filters.hiddenProjects = next
  }

  const flip = (key: TablePopover) => (tablePopover.open = tablePopover.open === key ? null : key)
</script>

<div class="filters">
  <input class="inp" type="text" placeholder="Filter tasks…" aria-label="Filter tasks"
    bind:value={table.filters.text} />
  {#each menus as menu (menu.key)}
    {@const open = tablePopover.open === menu.key}
    {@const n = hidden(menu.field).filter((k) => menu.items.some((i) => i.key === k)).length}
    <div class="host" data-pop={menu.key}>
      <button type="button" class="dd" class:filtered={n > 0} aria-expanded={open} onclick={() => flip(menu.key)}
        >{menu.label}{' '}<span aria-hidden="true">▾</span></button
      >
      {#if open}
        <div class="pop" role="group" aria-label={menu.label}>
          {#each menu.items as item (item.key)}
            <label class="opt">
              <input type="checkbox" checked={!hidden(menu.field).includes(item.key)}
                onchange={() => toggle(menu.field, item.key)} />
              {item.label}
            </label>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
  <label class="tog">
    <input type="checkbox" bind:checked={table.filters.showCompleted} />
    Show completed
  </label>
</div>

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 34px;
  }
  .inp,
  .dd {
    padding: 3px 9px;
    border: 1px solid #ccc;
    border-radius: 6px;
    background: #fff;
    color: var(--text);
    font: inherit;
  }
  .inp {
    min-width: 170px;
  }
  .dd {
    cursor: pointer;
  }
  .dd.filtered {
    border-color: var(--text);
    font-weight: 600;
  }
  .host {
    position: relative;
  }
  /* Grows to fit its items; never scrolls inside itself. */
  .pop {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 160px;
    padding: 6px;
    border-radius: 8px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
  }
  .opt {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 6px;
    border-radius: 4px;
    white-space: nowrap;
    cursor: pointer;
  }
  .opt:hover {
    background: #f3f1ec;
  }
  .tog {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-left: auto;
    color: #555;
    cursor: pointer;
  }
</style>
