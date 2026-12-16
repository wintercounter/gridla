import type { GridPoint, GridResizeEdge } from '../core'
import { GRID_DATA } from './attributes'
import type { GridAutoScrollBehavior } from './auto-scroll'
export type { GridAutoScrollOptions, GridAutoScrollBehavior } from './auto-scroll'
import { liftItemPaint, type PaintLift } from './paint-lift'
import type { GridController } from './controller'
import type { TransferScope } from './transfer'

const RESIZE_EDGES: ReadonlySet<string> = new Set(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'])

/**
 * The subset of a pointer event the gesture reads. Native `PointerEvent`s and
 * React's synthetic pointer events both satisfy it.
 */
export type GridPointerEventLike = {
  pointerId: number
  clientX: number
  clientY: number
  button?: number
  pointerType?: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  target: unknown
  preventDefault: () => void
}

/**
 * The subset of a keyboard event the gesture reads. Native `KeyboardEvent`s
 * and React's synthetic keyboard events both satisfy it.
 */
export type GridKeyboardEventLike = {
  key: string
  shiftKey?: boolean
  altKey?: boolean
  preventDefault: () => void
}

/** Per-gesture callbacks and switches. Change them at any time with `setOptions`. */
export type GridPointerGestureOptions = {
  /**
   * Called with the item id when a press does not turn into a drag (a click).
   * Selection already happened on pointer down.
   */
  onItemClick?: (itemId: string) => void
  /** Called when Delete or Backspace is pressed with an item selected. */
  onDeleteKey?: (itemId: string) => void
  /** Set `false` to disable pointer-driven gestures. Default `true`. */
  enabled?: boolean
  /** Lift the real held item above clipping ancestors during pointer moves. Default `false`. Requires native popovers; unsupported paint contexts keep local rendering. */
  liftOnMove?: boolean
  /** Optional edge scrolling behavior from `createAutoScroll`. Disabled by default. */
  autoScroll?: GridAutoScrollBehavior
}

/**
 * Dependencies of `createPointerGesture` beyond the controller. Everything is
 * optional: by default the canvas element is the one registered on the
 * controller's gesture API, and no transfer scope is consulted.
 */
export type GridPointerGestureDeps = GridPointerGestureOptions & {
  /** The canvas element; used for pointer capture and coordinate conversion. */
  getElement?: () => HTMLElement | null
  /** Convert client coordinates to canvas pixels. Defaults to subtracting the element's rect. */
  toLocal?: (client: GridPoint) => GridPoint | null
  /** Transfer scope the controller is registered in, for cross-canvas drags. */
  scope?: TransferScope | null
}

/**
 * Pointer and keyboard state machine for one canvas. Feed it events (or let
 * `bindPointer`/`bindKeyboard` attach native listeners) and it drives the
 * controller's gesture API.
 */
export type GridPointerGesture = {
  /** Press: selects the item under a drag handle, or starts a resize on a resize handle. */
  pointerDown: (event: GridPointerEventLike) => void
  /** Move: turns a press into a drag past the threshold, then tracks the gesture. */
  pointerMove: (event: GridPointerEventLike) => void
  /** Release: reports a click for an unmoved press, otherwise commits the gesture. */
  pointerUp: (event: GridPointerEventLike) => void
  /** Cancel: abandons the gesture without committing. */
  pointerCancel: (event: GridPointerEventLike) => void
  /** Escape cancels; arrows nudge the selected item (Alt resizes, Shift x4); Delete reports. */
  keyDown: (event: GridKeyboardEventLike) => void
  /** Replace the callbacks and the `enabled` switch. */
  setOptions: (options: GridPointerGestureOptions) => void
  /**
   * Attach `pointerdown`/`pointermove`/`pointerup`/`pointercancel` listeners to
   * `element`. Returns a function that removes them.
   */
  bindPointer: (element: HTMLElement) => () => void
  /** Attach a `keydown` listener to `element`. Returns a function that removes it. */
  bindKeyboard: (element: HTMLElement) => () => void
  /** Abandon any gesture in progress and release pointer capture. */
  destroy: () => void
}

type Pending = {
  itemId: string
  element: HTMLElement | null
  pointerId: number
  clientStart: GridPoint
  local: GridPoint
}

type Active = {
  pointerId: number
  mode: 'move' | 'resize'
  clientStart: GridPoint
  axisLock: { axis: 'x' | 'y'; anchor: GridPoint } | null
}

function setSelectionSuppressed(active: boolean) {
  if (typeof document === 'undefined') return
  if (active) {
    document.documentElement.setAttribute('data-gridla-dragging', '')
    document.getSelection()?.removeAllRanges()
  } else {
    document.documentElement.removeAttribute('data-gridla-dragging')
  }
}

function closestElement(target: unknown): Element | null {
  return typeof Element !== 'undefined' && target instanceof Element ? target : null
}

/**
 * Create the pointer and keyboard state machine for `controller`. Mark items
 * with `data-gridla-item`, drag surfaces with `data-gridla-drag-handle`, and
 * resize handles with `data-gridla-resize-handle` + `data-gridla-edge`
 * (see `GRID_DATA`).
 *
 * Behavior:
 * - press on a drag handle selects the item; moving past the threshold starts a move;
 * - press on a resize handle starts a resize immediately;
 * - Shift locks a move to the dominant axis; Ctrl/Cmd bypasses alignment snapping;
 * - Escape cancels; arrow keys nudge the selected item (Alt resizes, Shift x4);
 * - `autoScroll` opts moves into proportional edge scrolling of the nearest
 *   scrollable ancestors, falling back to the viewport at their limits.
 *
 * Active moves and resizes rebase the latest client pointer on native scroll,
 * even with auto scrolling disabled. Custom `toLocal` functions must measure
 * current scroll geometry. Scrolling only updates previews; release commits
 * once. Cancellation, capture loss, blur, disabling and destruction stop all
 * scrolling and remove the active listeners.
 */
export function createPointerGesture<TData = unknown>(
  controller: GridController<TData>,
  deps: GridPointerGestureDeps = {},
): GridPointerGesture {
  const { id, gesture, store, actions } = controller
  const scope = deps.scope ?? null
  const getElement = deps.getElement ?? gesture.getElement
  const toLocal =
    deps.toLocal ??
    ((client: GridPoint): GridPoint | null => {
      const element = getElement()
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        x: client.x - rect.left + element.scrollLeft,
        y: client.y - rect.top + element.scrollTop,
      }
    })
  let options: GridPointerGestureOptions = deps
  let paintLift: PaintLift | null = null
  let pending: Pending | null = null
  let active: Active | null = null
  let latestPointer: GridPointerEventLike | null = null
  let applied: { x: number; y: number; snap: boolean } | null = null
  let stopTracking: (() => void) | null = null
  const scrollContext = {
    getElement,
    onScroll: () => {
      if (latestPointer) updateActive(latestPointer, true)
    },
  }
  let scroller = options.autoScroll?.(scrollContext)
  const trackScroll = () => {
    stopTracking?.()
    const doc = getElement()?.ownerDocument
    const view = doc?.defaultView
    const scroll = () => {
      if (latestPointer) updateActive(latestPointer, true)
    }
    doc?.addEventListener('scroll', scroll, true)
    view?.addEventListener('blur', cancel)
    const unsubscribe = store.subscribe(() => {
      if (active && !store.getSnapshot().interaction) finish(false)
    })
    stopTracking = () => {
      doc?.removeEventListener('scroll', scroll, true)
      view?.removeEventListener('blur', cancel)
      unsubscribe()
    }
  }

  let captured: Element | null = null
  let pressed = false

  const cancel = () => finish(false)
  const lost = (event: Event) => {
    if (
      event.target === captured &&
      'pointerId' in event &&
      event.pointerId === (active ?? pending)?.pointerId
    )
      cancel()
  }

  const detach = () => {
    captured?.removeEventListener('lostpointercapture', lost)
    captured?.ownerDocument.defaultView?.removeEventListener('blur', cancel)
    captured = null
  }

  const capture = (pointerId: number, element: Element | null = getElement()) => {
    if (!element || element === captured) return
    try {
      element.setPointerCapture(pointerId)
    } catch {
      return // Synthetic events and detached handles may not have a live pointer.
    }
    detach()
    captured = element
    element.addEventListener('lostpointercapture', lost)
    element.ownerDocument.defaultView?.addEventListener('blur', cancel)
  }

  const finish = (commit: boolean) => {
    scroller?.stop()
    stopTracking?.()
    stopTracking = null
    latestPointer = null
    applied = null
    paintLift?.destroy()
    paintLift = null
    const current = active
    const pointer = current ?? pending
    active = null
    pending = null
    const element = captured
    detach()
    if (pointer && element?.hasPointerCapture(pointer.pointerId))
      element.releasePointerCapture(pointer.pointerId)
    if (!current) return
    setSelectionSuppressed(false)
    if (commit && current.mode === 'move' && scope && scope.drop(id)) return
    if (!commit) scope?.cancel()
    if (commit) gesture.commit()
    else gesture.cancel()
  }

  const pointerDown = (event: GridPointerEventLike) => {
    if (options.enabled === false || active || pending) return
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const target = closestElement(event.target)
    if (!target) return
    const local = toLocal({ x: event.clientX, y: event.clientY })
    if (!local) return

    pressed = 'buttons' in event && typeof event.buttons === 'number' && event.buttons !== 0
    const resizeHandle = target.closest<HTMLElement>(`[${GRID_DATA.resizeHandle}]`)
    if (resizeHandle) {
      const owner = resizeHandle.closest<HTMLElement>(`[${GRID_DATA.item}]`)
      const itemId =
        resizeHandle.getAttribute(GRID_DATA.resizeHandle) || owner?.getAttribute(GRID_DATA.item)
      const edge = resizeHandle.getAttribute(GRID_DATA.edge)
      if (!itemId || !edge || !RESIZE_EDGES.has(edge)) return
      if (!gesture.beginResize(itemId, edge as GridResizeEdge, local, event.pointerId)) return
      active = {
        pointerId: event.pointerId,
        mode: 'resize',
        clientStart: { x: event.clientX, y: event.clientY },
        axisLock: null,
      }
      capture(event.pointerId)
      trackScroll()
      rememberPointer(event)
      setSelectionSuppressed(true)
      event.preventDefault()
      return
    }

    const dragHandle = target.closest<HTMLElement>(`[${GRID_DATA.dragHandle}]`)
    if (!dragHandle) return
    const owner = dragHandle.closest<HTMLElement>(`[${GRID_DATA.item}]`)
    const itemId =
      dragHandle.getAttribute(GRID_DATA.dragHandle) || owner?.getAttribute(GRID_DATA.item)
    if (!itemId) return
    actions.select(itemId)
    pending = {
      itemId,
      element: owner?.getAttribute(GRID_DATA.item) === itemId ? owner : null,
      pointerId: event.pointerId,
      clientStart: { x: event.clientX, y: event.clientY },
      local,
    }
    // A fast first move can already be outside this canvas. Keep the original
    // click target until the drag threshold hands capture over to the canvas.
    capture(event.pointerId, target)
  }

  const pointerMove = (event: GridPointerEventLike) => {
    if (
      pressed &&
      (active ?? pending)?.pointerId === event.pointerId &&
      'buttons' in event &&
      event.buttons === 0
    )
      return cancel()
    const waiting = pending
    if (waiting && waiting.pointerId === event.pointerId) {
      const dx = event.clientX - waiting.clientStart.x
      const dy = event.clientY - waiting.clientStart.y
      if (Math.hypot(dx, dy) < controller.getConfig().dragThreshold) return
      // Measure before adapters publish their first move preview.
      if (options.liftOnMove && waiting.element)
        paintLift = liftItemPaint(waiting.element, waiting.clientStart)
      if (!gesture.beginMove(waiting.itemId, waiting.local, event.pointerId)) return cancel()
      pending = null
      active = {
        pointerId: event.pointerId,
        mode: 'move',
        clientStart: waiting.clientStart,
        axisLock: null,
      }
      capture(event.pointerId)
      trackScroll()
      rememberPointer(event)
      setSelectionSuppressed(true)
    }

    const current = active
    if (!current || current.pointerId !== event.pointerId) return

    rememberPointer(event)
    updateActive(event)
  }

  function rememberPointer(event: GridPointerEventLike) {
    latestPointer = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      target: null,
      preventDefault() {},
    }
  }

  function updateActive(event: GridPointerEventLike, rebase = false) {
    const current = active
    if (!current) return
    let clientX = event.clientX
    let clientY = event.clientY
    if (current.mode === 'move') {
      if (event.shiftKey && !current.axisLock) {
        const dx = event.clientX - current.clientStart.x
        const dy = event.clientY - current.clientStart.y
        current.axisLock = {
          axis: Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y',
          anchor: { x: event.clientX, y: event.clientY },
        }
      } else if (!event.shiftKey && current.axisLock) {
        current.axisLock = null
      }
      if (current.axisLock?.axis === 'x') clientY = current.axisLock.anchor.y
      if (current.axisLock?.axis === 'y') clientX = current.axisLock.anchor.x
    }
    const local = toLocal({ x: clientX, y: clientY })
    if (!local) return
    const modifiers = { snap: !(event.ctrlKey || event.metaKey) }
    if (current.mode === 'move') scroller?.update({ x: clientX, y: clientY })
    // Native scroll events may follow an animation tick. Rebase once for the
    // measured coordinates rather than solving twice for that same scroll.
    if (
      rebase &&
      applied?.x === local.x &&
      applied.y === local.y &&
      applied.snap === modifiers.snap
    )
      return
    applied = { ...local, ...modifiers }

    if (current.mode === 'resize') {
      gesture.updateResize(local, modifiers)
      return
    }
    paintLift?.update({ x: clientX, y: clientY })
    gesture.updateMove(local, modifiers)
    if (scope) {
      const interaction = store.getSnapshot().interaction
      if (interaction) scope.track(id, interaction.itemId, { x: clientX, y: clientY })
    }
  }

  const pointerUp = (event: GridPointerEventLike) => {
    const waiting = pending
    if (waiting && waiting.pointerId === event.pointerId) {
      finish(false)
      options.onItemClick?.(waiting.itemId)
      return
    }
    if (!active || active.pointerId !== event.pointerId) return
    finish(true)
  }

  const pointerCancel = (event: GridPointerEventLike) => {
    if ((active ?? pending)?.pointerId === event.pointerId) cancel()
  }

  const keyDown = (event: GridKeyboardEventLike) => {
    if (event.key === 'Escape') {
      if (active || pending) {
        cancel()
        event.preventDefault()
      }
      return
    }
    const state = store.getSnapshot()
    const selectedId = state.selectedId
    if (!selectedId) return
    const item = state.layout.items.find((entry) => entry.id === selectedId)
    if (!item) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (options.onDeleteKey) {
        options.onDeleteKey(selectedId)
        event.preventDefault()
      }
      return
    }
    const step = controller.getConfig().keyboardStep * (event.shiftKey ? 4 : 1)
    const delta: Record<string, GridPoint> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    }
    const move = delta[event.key]
    if (!move) return
    event.preventDefault()
    if (event.altKey) {
      actions.resize(selectedId, { edge: 'se', delta: move }, { snap: false })
      return
    }
    actions.move(selectedId, { x: item.x + move.x, y: item.y + move.y }, { snap: false })
  }

  return {
    pointerDown,
    pointerMove,
    pointerUp,
    pointerCancel,
    keyDown,
    setOptions: (next) => {
      if (next.autoScroll !== options.autoScroll) {
        scroller?.stop()
        scroller = next.autoScroll?.(scrollContext)
      }
      options = next
      if (next.enabled === false) cancel()
      if (!next.liftOnMove) {
        paintLift?.destroy()
        paintLift = null
      }
    },
    bindPointer: (element) => {
      const down = (event: PointerEvent) => pointerDown(event)
      const move = (event: PointerEvent) => pointerMove(event)
      const up = (event: PointerEvent) => pointerUp(event)
      const canceled = (event: PointerEvent) => pointerCancel(event)
      element.addEventListener('pointerdown', down)
      element.addEventListener('pointermove', move)
      element.addEventListener('pointerup', up)
      element.addEventListener('pointercancel', canceled)
      return () => {
        element.removeEventListener('pointerdown', down)
        element.removeEventListener('pointermove', move)
        element.removeEventListener('pointerup', up)
        element.removeEventListener('pointercancel', canceled)
      }
    },
    bindKeyboard: (element) => {
      const down = (event: KeyboardEvent) => keyDown(event)
      element.addEventListener('keydown', down)
      return () => element.removeEventListener('keydown', down)
    },
    destroy: cancel,
  }
}
