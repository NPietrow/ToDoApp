<script lang="ts">
  // One task card in a Grid cell. The tick box ticks; a click anywhere else on the card opens
  // the pop-up (a link inside it is followed instead). Right-click, Shift+F10 and the ContextMenu key open its menu
  // (shown by the Grid); Enter opens the task and Delete deletes it. The project's accent comes from the enclosing cell's
  // --accent custom property. In picking mode a click (or Enter) anywhere but the tick box pins or
  // unpins the card instead, and dragging, the menu and Delete are off.
  import { isToday } from '../lib/dates'
  import DueChip from './DueChip.svelte'
  import { deleteWithUndo } from '../lib/menus'
  import { app } from '../lib/state.svelte'
  import { tickBox } from '../lib/tick.svelte'
  import { setPinned } from '../lib/today'
  import type { Task } from '../lib/types'
  import { ui } from '../lib/ui.svelte'
  import PinIcon from './PinIcon.svelte'

  let { task, compact = false }: { task: Task; compact?: boolean } = $props()

  const tick = tickBox(() => task)
  const done = $derived(tick.done)
  const pinned = $derived(isToday(task, app.today))

  // A drag that ends over its own card must not also count as a click. A drag the browser
  // dropped without a dragend is forgotten at the next press.
  let dragged = false

  function togglePin() {
    void setPinned(task, !pinned, app.today)
  }

  function onclick(e: MouseEvent) {
    if (dragged || (e.target as HTMLElement).closest('a, .bx, .pin-btn')) return
    if (ui.picking) togglePin()
    else ui.openTaskId = task.id
  }

  function dragStart(e: DragEvent) {
    // Only the card itself drags; the tick box and pin button (and anything inside the card) never starts one.
    if ((e.target as HTMLElement).closest('.bx, .pin-btn')) {
      e.preventDefault()
      return
    }
    dragged = true
    e.dataTransfer?.setData('text/x-task-id', task.id)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  function openMenu(x: number, y: number) {
    ui.contextMenu = { x, y, kind: 'task', id: task.id }
  }

  function onkeydown(e: KeyboardEvent) {
    // Only keys pressed on the card itself, never on the tick box.
    if (e.target !== e.currentTarget) return
    if (ui.picking) {
      if (e.key === 'Enter') {
        e.preventDefault()
        togglePin()
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      ui.openTaskId = task.id
    } else if (e.key === 'Delete') {
      e.preventDefault()
      void deleteWithUndo(task)
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      openMenu(r.left + 16, r.top + r.height / 2)
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (the card is the keyboard target for Enter, Delete and the menu) -->
<div class="t" class:pin={pinned && !compact} class:done class:compact class:picking={ui.picking} class:picked={ui.picking && pinned && !done}
  data-task-id={task.id} draggable={!ui.picking} ondragstart={dragStart} ondragend={() => setTimeout(() => (dragged = false))} onpointerdown={() => (dragged = false)}
  {onclick} role="group" tabindex="0" {onkeydown}
  oncontextmenu={(e) => {
    e.preventDefault()
    if (!ui.picking) openMenu(e.clientX, e.clientY)
  }}
>
  <button type="button" class="bx" role="checkbox" aria-checked={done} aria-label={task.title}
    draggable="false" onclick={tick.toggle}
  ></button>
  <span class="body">
    <span class="title">{task.title}</span>
    {#if !compact}
      {#if task.due_date}<DueChip due={task.due_date} done={task.status === 'done'} />{/if}
      {#if task.status === 'blocked'}<span class="chip blk">Blocked</span>{/if}
      {#if task.description}<span class="desc" role="img" aria-label="has description">≡</span>{/if}
    {/if}
  </span>
  {#if !compact}<button type="button" class="pin-btn" class:on={pinned} draggable="false"
    aria-label={pinned ? 'Remove from today' : 'Add to today'}
    onclick={(e) => {
      e.stopPropagation()
      togglePin()
    }}
  ><PinIcon filled={pinned} /></button>{/if}
</div>

<style>
  .t {
    display: flex;
    gap: 9px;
    align-items: flex-start;
    background: #fff;
    border-radius: 8px;
    padding: 7px 9px;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
    line-height: 1.35;
    cursor: pointer;
  }
  /* Hover: a thin ring in the project's accent and a slightly deeper shadow, so the card reads
     as clickable. Instant, no transition. Also applies to done cards, which keep their grey text. */
  .t:hover {
    box-shadow:
      0 0 0 1px var(--accent, #9a9a9a),
      0 2px 6px rgba(0, 0, 0, 0.1);
  }
  .body {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .pin {
    font-weight: 700;
  }
  .t:focus-visible {
    outline: 2px solid var(--accent, #9a9a9a);
    outline-offset: 1px;
  }
  .done {
    color: #aaa;
    text-decoration: line-through;
    background: rgba(255, 255, 255, 0.55);
    box-shadow: none;
  }
  .bx {
    flex-shrink: 0;
    box-sizing: border-box;
    width: 15px;
    height: 15px;
    margin: 1px 0 0;
    padding: 0;
    border: 2px solid var(--accent, #9a9a9a);
    border-radius: 4px;
    background: #fff;
    cursor: pointer;
  }
  /* Revealed instantly on hover or keyboard focus; always shown when pinned. No transition. */
  .pin-btn {
    flex-shrink: 0;
    margin: 0 0 0 auto;
    padding: 1px;
    border: 0;
    background: none;
    color: #8a8a8a;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    visibility: hidden;
  }
  .t:hover .pin-btn,
  .t:focus-within .pin-btn,
  .pin-btn.on {
    visibility: visible;
  }
  .pin-btn.on {
    color: var(--accent, #9a9a9a);
  }
  .pin-btn:hover {
    color: #333;
  }
  /* Picking mode: every card shows its pin, faint until picked; picked cards get a dark ring
     (also on hover, which would otherwise swap in the accent ring). */
  .picking .pin-btn {
    visibility: visible;
    color: #c4c4c4;
  }
  .picking .pin-btn.on,
  .picking .pin-btn:hover {
    color: var(--text);
  }
  .t.picked,
  .t.picked:hover {
    box-shadow:
      0 0 0 1.5px var(--text),
      0 1px 2px rgba(0, 0, 0, 0.06);
  }
  .done .bx {
    background: var(--accent, #9a9a9a);
  }
  .chip {
    margin-left: 4px;
    padding: 0 6px;
    border-radius: 8px;
    font-size: 0.84em;
    white-space: nowrap;
  }
  .body :global(.due) {
    margin-left: 4px;
  }
  .blk {
    color: var(--blocked-fg);
    background: var(--blocked-bg);
    font-weight: 700;
  }
  /* Folded done tasks: one faint struck-through line, no card. Instant, no transition. */
  .compact {
    gap: 7px;
    align-items: center;
    padding: 2px 9px;
    background: none;
    box-shadow: none;
    font-size: 0.85em;
    line-height: 1.3;
  }
  .compact:hover {
    box-shadow: none;
    background: rgba(255, 255, 255, 0.45);
  }
  .compact .bx {
    width: 11px;
    height: 11px;
    margin: 0;
    border-width: 1.5px;
    border-radius: 3px;
  }
  .compact .body {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .desc {
    margin-left: 4px;
    color: #8a8a8a;
    font-weight: 400;
  }
</style>
