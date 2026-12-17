<script lang="ts">
  // The bulk bar: shown in the filter row's place while any Table row is selected. Each action
  // runs on the selected tasks in their current row order. A success clears the selection; a
  // failure keeps it, so the same action can be tried again.
  import { tick } from 'svelte'
  import { planDelete, planDone, planDue, planStatus, planToday, runPlan, type BulkPlan } from '../lib/bulk'
  import { app } from '../lib/state.svelte'
  import { clearSelection, tablePopover, type TablePopover } from '../lib/tableState.svelte'
  import { STATUS_LABELS, type Status, type Task } from '../lib/types'
  import DatePicker from './DatePicker.svelte'

  let { selected }: { selected: Task[] } = $props()

  const STATUSES: Exclude<Status, 'done'>[] = ['not_started', 'in_progress', 'blocked']

  let running = $state(false)

  async function act(plan: (tasks: Task[]) => BulkPlan) {
    tablePopover.open = null
    if (selected.length === 0 || running) return
    running = true
    try {
      if (await runPlan(plan(selected))) {
        clearSelection()
        // The bar unmounts with the selection, taking focus with it: put it on the header box.
        await tick()
        document.querySelector<HTMLElement>('[aria-label="Select all visible tasks"]')?.focus()
      }
    } finally {
      running = false
    }
  }

  const flip = (key: TablePopover) => (tablePopover.open = tablePopover.open === key ? null : key)
</script>

<div class="bulk" role="toolbar" aria-label="Selected tasks">
  <b class="count">{selected.length} selected</b>
  <div class="host" data-pop="due">
    <button type="button" class="bb" aria-expanded={tablePopover.open === 'due'} disabled={running}
      onclick={() => flip('due')}>Set due date</button
    >
    {#if tablePopover.open === 'due'}
      <div class="pop">
        <DatePicker value={null} onchange={(day) => void act((ts) => planDue(ts, day))} />
      </div>
    {/if}
  </div>
  <div class="host" data-pop="status">
    <button type="button" class="bb" aria-haspopup="menu" aria-expanded={tablePopover.open === 'status'}
      disabled={running} onclick={() => flip('status')}>Set status{' '}<span aria-hidden="true">▾</span></button
    >
    {#if tablePopover.open === 'status'}
      <div class="pop menu" role="menu" aria-label="Set status">
        {#each STATUSES as s (s)}
          <button type="button" class="item" role="menuitem" onclick={() => void act((ts) => planStatus(ts, s))}
            >{STATUS_LABELS[s]}</button
          >
        {/each}
      </div>
    {/if}
  </div>
  <button type="button" class="bb" disabled={running}
    onclick={() => void act((ts) => planToday(ts, app.today))}>Add to today</button
  >
  <button type="button" class="bb" disabled={running} onclick={() => void act(planDone)}>Mark done</button>
  <button type="button" class="bb del" disabled={running} onclick={() => void act(planDelete)}>Delete</button>
  <button type="button" class="clr" onclick={clearSelection}>Clear{' '}<span aria-hidden="true">✕</span></button>
</div>

<style>
  .bulk {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 22px;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--text);
    color: #fff;
  }
  .count {
    margin-right: 6px;
  }
  .bb,
  .clr {
    padding: 2px 9px;
    border: 1px solid rgba(255, 255, 255, 0.35);
    border-radius: 6px;
    background: none;
    color: #fff;
    font: inherit;
    cursor: pointer;
  }
  .bb:hover {
    background: rgba(255, 255, 255, 0.12);
  }
  .bb:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .bb.del {
    border-color: #e7a59a;
    color: #ffd6cf;
  }
  .clr {
    margin-left: auto;
    border-color: transparent;
    color: #bbb;
  }
  .clr:hover {
    color: #fff;
  }
  .host {
    position: relative;
  }
  /* Grows to fit; never scrolls inside itself. */
  .pop {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 5;
    padding: 8px;
    border-radius: 8px;
    background: #fff;
    color: var(--text);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
  }
  .menu {
    display: flex;
    flex-direction: column;
    min-width: 140px;
    padding: 4px;
  }
  .item {
    padding: 4px 8px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .item:hover,
  .item:focus-visible {
    background: #f3f1ec;
  }
</style>
