import type { GridPoint } from '../core'

/** Optional edge scrolling during pointer moves. Distances use CSS pixels. */
export type GridAutoScrollOptions = {
  /** Edge activation distance. Default `48`. */
  threshold?: number
  /** Maximum speed at the edge, in pixels per second. Default `800`. */
  maxSpeed?: number
}

/** Opt-in behavior instantiated separately by each pointer gesture. */
export type GridAutoScrollBehavior = (context: {
  getElement: () => HTMLElement | null
  onScroll: () => void
}) => {
  update(pointer: GridPoint): void
  stop(): void
}

type ScrollTarget = {
  element: HTMLElement
  left: number
  top: number
  right: number
  bottom: number
  x: boolean
  y: boolean
}

const positive = (value: number | undefined, fallback: number) =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback

function targets(canvas: HTMLElement, view: Window): ScrollTarget[] {
  const doc = canvas.ownerDocument
  const root = doc.scrollingElement as HTMLElement | null
  const result: ScrollTarget[] = []
  // Clipping ancestors constrain the edge of inner scrollers, even if they do
  // not themselves scroll. The viewport is always the outermost clipping rect.
  let clip = { left: 0, top: 0, right: view.innerWidth, bottom: view.innerHeight }
  const ancestors: HTMLElement[] = []
  for (let node: HTMLElement | null = canvas; node; node = node.parentElement)
    ancestors.unshift(node)
  for (const element of ancestors) {
    if (element === root) continue
    const style = view.getComputedStyle(element)
    const clipsX = /auto|scroll|hidden|clip/.test(style.overflowX)
    const clipsY = /auto|scroll|hidden|clip/.test(style.overflowY)
    if (!clipsX && !clipsY) continue
    const rect = element.getBoundingClientRect()
    clip = {
      left: clipsX ? Math.max(clip.left, rect.left + element.clientLeft) : clip.left,
      right: clipsX
        ? Math.min(clip.right, rect.left + element.clientLeft + element.clientWidth)
        : clip.right,
      top: clipsY ? Math.max(clip.top, rect.top + element.clientTop) : clip.top,
      bottom: clipsY
        ? Math.min(clip.bottom, rect.top + element.clientTop + element.clientHeight)
        : clip.bottom,
    }
    if (/auto|scroll/.test(style.overflowX) || /auto|scroll/.test(style.overflowY))
      result.unshift({
        element,
        ...clip,
        x: /auto|scroll/.test(style.overflowX),
        y: /auto|scroll/.test(style.overflowY),
      })
  }
  if (root)
    result.push({
      element: root,
      left: 0,
      top: 0,
      right: view.innerWidth,
      bottom: view.innerHeight,
      x: true,
      y: true,
    })
  return result
}

function velocity(pointer: number, start: number, end: number, threshold: number) {
  if (pointer < start || pointer > end || end <= start) return 0
  const edge = Math.min(threshold, (end - start) / 2)
  if (pointer < start + edge) return -(1 - (pointer - start) / edge)
  if (pointer > end - edge) return 1 - (end - pointer) / edge
  return 0
}

/** Create reusable, opt-in edge scrolling for pointer gesture/canvas options.
 * Each gesture gets independent animation state. Unused consumers can tree-shake
 * this behavior; defaults and manual scroll rebasing need no DOM scroll engine. */
export function createAutoScroll(options: GridAutoScrollOptions = {}): GridAutoScrollBehavior {
  return ({ getElement, onScroll }) => {
    let point: GridPoint | null = null
    let frame: number | null = null
    let view: Window | null = null
    let previous: number | null = null
    const remainder = { x: 0, y: 0 }
    const owners: { x: HTMLElement | null; y: HTMLElement | null } = { x: null, y: null }
    const stop = () => {
      if (frame !== null) view?.cancelAnimationFrame(frame)
      frame = null
      previous = null
      point = null
      remainder.x = remainder.y = 0
      owners.x = owners.y = null
    }
    const tick = (time: number) => {
      frame = null
      const canvas = getElement()
      if (!canvas || !canvas.isConnected || !view || !point) return stop()
      const threshold = positive(options.threshold, 48)
      const speed = positive(options.maxSpeed, 800)
      // Avoid a jump after a suspended frame or tab. Native scroll is immediate;
      // the animation supplies the smooth motion rather than CSS scroll-behavior.
      const seconds = previous === null ? 1 / 60 : Math.min(32, Math.max(0, time - previous)) / 1000
      previous = time
      const candidates = targets(canvas, view)
      let moving = false,
        changed = false
      for (const axis of ['x', 'y'] as const) {
        let owner: HTMLElement | null = null
        for (const target of candidates) {
          if (
            !target[axis] ||
            point.x < target.left ||
            point.x > target.right ||
            point.y < target.top ||
            point.y > target.bottom
          )
            continue
          const amount =
            velocity(
              point[axis],
              axis === 'x' ? target.left : target.top,
              axis === 'x' ? target.right : target.bottom,
              threshold,
            ) *
            speed *
            seconds
          if (!amount) continue
          const element = target.element
          const before = axis === 'x' ? element.scrollLeft : element.scrollTop
          const extent =
            axis === 'x'
              ? element.scrollWidth - element.clientWidth
              : element.scrollHeight - element.clientHeight
          const rtl = axis === 'x' && view.getComputedStyle(element).direction === 'rtl'
          const min = rtl ? -extent : 0,
            max = rtl ? 0 : extent
          if (extent <= 0 || (amount < 0 ? before <= min : before >= max)) continue
          owner = element
          moving = true
          if (owners[axis] !== element) remainder[axis] = 0
          const delta = Math.trunc(amount + remainder[axis])
          remainder[axis] += amount - delta
          if (delta) {
            element.scrollBy({
              left: axis === 'x' ? delta : 0,
              top: axis === 'y' ? delta : 0,
              behavior: 'instant',
            })
            changed ||= (axis === 'x' ? element.scrollLeft : element.scrollTop) !== before
          }
          break
        }
        owners[axis] = owner
        if (!owner) remainder[axis] = 0
      }
      if (changed) onScroll()
      if (moving && point) {
        if (frame === null) frame = view.requestAnimationFrame(tick)
      } else previous = null
    }
    return {
      update(next: GridPoint) {
        point = next
        view = getElement()?.ownerDocument.defaultView ?? null
        if (frame === null && view) frame = view.requestAnimationFrame(tick)
      },
      stop,
    }
  }
}
