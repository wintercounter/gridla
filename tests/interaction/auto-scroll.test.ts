import { createAutoScroll } from 'gridla/auto-scroll'
import { afterEach, describe, expect, it, mock } from 'bun:test'
import { createItem } from 'gridla'
import {
  createGridController,
  createPointerGesture,
  type GridPointerGestureOptions,
} from 'gridla/interaction'

const cleanups: (() => void)[] = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})

function dimensions(
  element: HTMLElement,
  width: number,
  height: number,
  scrollWidth: number,
  scrollHeight: number,
) {
  for (const [key, value] of Object.entries({
    clientWidth: width,
    clientHeight: height,
    scrollWidth,
    scrollHeight,
  }))
    Object.defineProperty(element, key, { configurable: true, value })
  element.scrollBy = (options?: ScrollToOptions | number, y?: number) => {
    const { left = 0, top = 0 } =
      typeof options === 'number' ? { left: options, top: y } : (options ?? {})
    element.scrollLeft = Math.max(0, Math.min(scrollWidth - width, element.scrollLeft + left))
    element.scrollTop = Math.max(0, Math.min(scrollHeight - height, element.scrollTop + top))
  }
}
function rect(element: HTMLElement, read: () => { x: number; y: number; w: number; h: number }) {
  element.getBoundingClientRect = () => {
    const { x, y, w, h } = read()
    return { x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h, toJSON() {} }
  }
}
function setup(options: GridPointerGestureOptions = {}, nested = true) {
  const frames = new Map<number, FrameRequestCallback>()
  let frameId = 0,
    time = 0
  const raf = window.requestAnimationFrame,
    caf = window.cancelAnimationFrame
  window.requestAnimationFrame = (callback) => {
    frames.set(++frameId, callback)
    return frameId
  }
  window.cancelAnimationFrame = (id) => {
    frames.delete(id)
  }
  const viewport = { w: window.innerWidth, h: window.innerHeight }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 })
  const root = document.scrollingElement as HTMLElement
  const saved = ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight', 'scrollBy'].map(
    (key) => [key, Object.getOwnPropertyDescriptor(root, key)] as const,
  )
  dimensions(root, 500, 500, 1500, 4000)
  root.scrollTop = root.scrollLeft = 0
  const scroller = document.createElement('div')
  scroller.style.overflowX = scroller.style.overflowY = nested ? 'auto' : 'visible'
  dimensions(scroller, 400, 400, 1200, 3000)
  rect(scroller, () => ({ x: 100 - root.scrollLeft, y: 100 - root.scrollTop, w: 400, h: 400 }))
  const canvas = document.createElement('div')
  dimensions(canvas, 1200, 3000, 1200, 3000)
  rect(canvas, () => ({
    x: 100 - root.scrollLeft - scroller.scrollLeft,
    y: 100 - root.scrollTop - scroller.scrollTop,
    w: 1200,
    h: 3000,
  }))
  const item = document.createElement('div')
  item.dataset.gridlaItem = item.dataset.gridlaDragHandle = 'a'
  const resize = document.createElement('div')
  resize.dataset.gridlaResizeHandle = 'a'
  resize.dataset.gridlaEdge = 's'
  item.append(resize)
  canvas.append(item)
  scroller.append(canvas)
  document.body.append(scroller)
  const commit = mock(() => {})
  const controller = createGridController({
    responsive: false,
    snap: false,
    onCommit: commit,
    defaultLayout: {
      canvas: {
        width: 1200,
        height: 3000,
        heightMode: 'scrollable',
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
      },
      items: [createItem('a', { w: 80, h: 80 }, 50, 50)],
    },
  })
  controller.gesture.setElement(canvas)
  const pointer = createPointerGesture(controller, options)
  const event = (x: number, y: number, target: Element = item) => ({
    pointerId: 1,
    clientX: x,
    clientY: y,
    target,
    ctrlKey: true,
    preventDefault() {},
  })
  const move = (x: number, y: number) => pointer.pointerMove(event(x, y))
  const start = () => {
    pointer.pointerDown(event(160, 160))
    move(170, 170)
  }
  const frame = () => {
    const callbacks = [...frames.values()]
    frames.clear()
    time += 16
    callbacks.forEach((callback) => callback(time))
  }
  cleanups.push(() => {
    pointer.destroy()
    controller.destroy()
    scroller.remove()
    window.requestAnimationFrame = raf
    window.cancelAnimationFrame = caf
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewport.w })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport.h })
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(root, key, descriptor)
      else delete (root as unknown as Record<string, unknown>)[key]
    }
    root.scrollTop = root.scrollLeft = 0
  })
  return {
    root,
    scroller,
    canvas,
    controller,
    pointer,
    event,
    move,
    start,
    frame,
    frames,
    resize,
    commit,
  }
}

describe('pointer edge autoscroll', () => {
  it('is opt-in, waits for a drag, uses proportional animation and rebases a stationary pointer once', () => {
    const s = setup()
    s.start()
    s.move(250, 500)
    s.frame()
    expect(s.scroller.scrollTop).toBe(0)
    s.pointer.setOptions({ autoScroll: createAutoScroll({ threshold: 50, maxSpeed: 600 }) })
    s.move(250, 475)
    s.frame()
    expect(s.scroller.scrollTop).toBe(5)
    expect(s.root.scrollTop).toBe(0)
    expect(s.frames.size).toBe(1)
    const held = s.controller.store.getSnapshot().activeRect!
    expect(s.canvas.getBoundingClientRect().top + held.y).toBe(465)
    const state = s.controller.store.getSnapshot()
    s.scroller.dispatchEvent(new Event('scroll'))
    expect(s.controller.store.getSnapshot()).toBe(state)
    s.move(250, 500)
    s.frame()
    expect(s.scroller.scrollTop).toBe(14)
    expect(s.frames.size).toBe(1)
    s.move(250, 250)
    s.frame()
    expect(s.frames.size).toBe(0)
    expect(s.commit).not.toHaveBeenCalled()
  })
  it('scrolls nearest ancestors per axis, then the viewport at their limits, and reverses to the top', () => {
    const s = setup({ autoScroll: createAutoScroll({ maxSpeed: 600, threshold: 50 }) })
    s.start()
    s.move(500, 500)
    s.frame()
    expect(s.scroller.scrollTop).toBe(10)
    expect(s.scroller.scrollLeft).toBe(10)
    expect(s.root.scrollTop).toBe(0)
    s.scroller.scrollTop = 2600
    s.scroller.scrollLeft = 800
    s.frame()
    expect(s.root.scrollTop).toBeGreaterThan(0)
    expect(s.root.scrollLeft).toBeGreaterThan(0)
    s.move(0, 0)
    s.frame()
    expect(s.root.scrollTop).toBe(0)
    expect(s.root.scrollLeft).toBe(0)
    s.move(100, 100)
    for (let index = 0; index < 280; index++) s.frame()
    expect(s.scroller.scrollTop).toBe(0)
    expect(s.scroller.scrollLeft).toBe(0)
  })
  it('rebases manual ancestor and viewport scroll even without automatic scrolling, including resizes', () => {
    const s = setup()
    s.start()
    s.move(250, 250)
    const before = s.controller.store.getSnapshot().activeRect!
    s.scroller.scrollTop = 71
    s.scroller.dispatchEvent(new Event('scroll'))
    expect(s.controller.store.getSnapshot().activeRect!.y).toBe(before.y + 71)
    s.root.scrollTop = 29
    document.dispatchEvent(new Event('scroll'))
    expect(s.controller.store.getSnapshot().activeRect!.y).toBe(before.y + 100)
    s.pointer.pointerCancel(s.event(250, 250))
    s.pointer.pointerDown(s.event(170, 200, s.resize))
    s.move(170, 220)
    const height = s.controller.store.getSnapshot().activeRect!.h
    s.scroller.scrollTop += 12
    s.scroller.dispatchEvent(new Event('scroll'))
    expect(s.controller.store.getSnapshot().activeRect!.h).toBe(height + 12)
    expect(s.frames.size).toBe(0)
  })
  for (const end of ['up', 'cancel', 'escape', 'blur', 'destroy', 'controller', 'disable'] as const)
    it(`stops and cleans up on ${end}`, () => {
      const s = setup({ autoScroll: createAutoScroll() })
      s.pointer.pointerDown(s.event(160, 160))
      s.frame()
      expect(s.scroller.scrollTop).toBe(0)
      s.move(250, 500)
      s.frame()
      expect(s.scroller.scrollTop).toBeGreaterThan(0)
      if (end === 'up') s.pointer.pointerUp(s.event(250, 500))
      if (end === 'cancel') s.pointer.pointerCancel(s.event(250, 500))
      if (end === 'escape') s.pointer.keyDown({ key: 'Escape', preventDefault() {} })
      if (end === 'blur') window.dispatchEvent(new Event('blur'))
      if (end === 'destroy') s.pointer.destroy()
      if (end === 'controller') s.controller.actions.cancel()
      if (end === 'disable')
        s.pointer.setOptions({ enabled: false, autoScroll: createAutoScroll() })
      expect(s.frames.size).toBe(0)
      expect(s.controller.store.getSnapshot().interaction).toBeNull()
      s.frame()
      expect(s.commit.mock.calls.length).toBe(end === 'up' ? 1 : 0)
    })
  it('stops outside the viewport and when disabled during a gesture without committing it', () => {
    const s = setup({ autoScroll: createAutoScroll() }, false)
    s.start()
    s.move(250, 500)
    s.frame()
    expect(s.root.scrollTop).toBeGreaterThan(0)
    s.move(250, 510)
    s.frame()
    expect(s.frames.size).toBe(0)
    s.move(250, 500)
    s.frame()
    s.pointer.setOptions({ autoScroll: undefined })
    expect(s.frames.size).toBe(0)
    expect(s.controller.store.getSnapshot().interaction).not.toBeNull()
  })
})
