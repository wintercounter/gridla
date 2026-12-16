import { describe, expect, it } from 'bun:test'
import fc from 'fast-check'
import {
  createItem,
  fitCanvasToContent,
  rectsViolateGap,
  resizeItem,
  type GridItem,
  type GridLayout,
  type GridResizeEdge,
  type SolveOptions,
} from 'gridla'

const layout = (items: GridItem[], bounded = false): GridLayout => ({
  canvas: {
    width: 1000,
    height: 600,
    heightMode: bounded ? 'bounded' : 'scrollable',
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
  },
  items,
})
const item = (id: string, x: number, y: number, w = 100, h = 100): GridItem =>
  createItem(id, { w, h }, x, y)
const find = (result: ReturnType<typeof resizeItem>, id: string) =>
  result.layout.items.find((entry) => entry.id === id)!
const solve = (
  before: GridLayout,
  edge: GridResizeEdge,
  x: number,
  y: number,
  options?: SolveOptions,
) =>
  resizeItem({
    layout: before,
    itemId: 'active',
    edge,
    delta: { x, y },
    options: { gap: 10, snap: false, resizeStrategy: 'push', ...options },
  })

function valid(result: ReturnType<typeof resizeItem>, gap = 10) {
  expect(result.accepted).toBe(true)
  const solids = result.layout.items.filter((entry) => entry.policy?.collision !== 'ignore')
  for (let a = 0; a < solids.length; a++) {
    for (let b = a + 1; b < solids.length; b++) {
      expect(rectsViolateGap(solids[a]!, solids[b]!, gap)).toBe(false)
    }
  }
}

describe('resize strategies', () => {
  it('retains shrink as the default and supports explicit shrink', () => {
    const before = layout([item('active', 0, 0), item('next', 110, 0, 200)])
    for (const resizeStrategy of [undefined, 'shrink'] as const) {
      const result = solve(before, 'e', 40, 0, { resizeStrategy })
      valid(result)
      expect(find(result, 'next')).toMatchObject({ x: 150, w: 160 })
      expect(result.strategy).toBe('resize-shrink-neighbors')
    }
  })

  it('pushes a vertical chain without changing sibling dimensions or the opposite edge', () => {
    const before = layout([item('active', 20, 20), item('next', 20, 130), item('last', 20, 240)])
    const result = solve(before, 's', 0, 80)
    valid(result)
    expect(result.item).toMatchObject({ x: 20, y: 20, w: 100, h: 180 })
    expect(find(result, 'next')).toMatchObject({ y: 210, w: 100, h: 100 })
    expect(find(result, 'last')).toMatchObject({ y: 320, w: 100, h: 100 })
    expect(result.strategy).toBe('resize-push-neighbors')
    expect(result.shiftedSiblings).toBe(true)
    expect(before.items[1]!.y).toBe(130)
  })

  it.each([
    ['s', 0, 40, item('next', 200, 310), { x: 200, y: 350 }],
    ['n', 0, -40, item('next', 200, 90), { x: 200, y: 50 }],
    ['e', 40, 0, item('next', 310, 200), { x: 350, y: 200 }],
    ['w', -40, 0, item('next', 90, 200), { x: 50, y: 200 }],
  ] as const)('pushes outward along %s', (edge, dx, dy, next, expected) => {
    const before = layout([item('active', 200, 200), next])
    const result = solve(before, edge, dx, dy)
    valid(result)
    expect(find(result, 'next')).toMatchObject({ ...expected, w: 100, h: 100 })
    if (edge === 'n') expect(result.item.y + result.item.h).toBe(300)
    if (edge === 'w') expect(result.item.x + result.item.w).toBe(300)
  })

  it.each([
    ['se', 40, 40, item('vertical', 200, 310), item('horizontal', 310, 200)],
    ['sw', -40, 40, item('vertical', 200, 310), item('horizontal', 90, 200)],
    ['ne', 40, -40, item('vertical', 200, 90), item('horizontal', 310, 200)],
    ['nw', -40, -40, item('vertical', 200, 90), item('horizontal', 90, 200)],
  ] as const)('pushes both axes at the %s corner', (edge, dx, dy, vertical, horizontal) => {
    const result = solve(layout([item('active', 200, 200), vertical, horizontal]), edge, dx, dy)
    valid(result)
    expect(find(result, 'vertical')).toMatchObject({ w: 100, h: 100 })
    expect(find(result, 'horizontal')).toMatchObject({ w: 100, h: 100 })
  })

  it('uses the available axis for a diagonal neighbor at a bounded edge', () => {
    const before = layout([item('active', 790, 0), item('diagonal', 900, 110)], true)
    const result = solve(before, 'se', 40, 40)
    valid(result)
    expect(find(result, 'diagonal')).toMatchObject({ x: 900, y: 150, w: 100, h: 100 })
  })

  it('pushes parallel branches and their shared downstream neighbor', () => {
    const result = solve(
      layout([
        item('active', 0, 0, 210),
        item('left', 0, 110),
        item('right', 110, 110),
        item('bottom', 0, 220, 210),
      ]),
      's',
      0,
      50,
    )
    valid(result)
    expect(find(result, 'left').y).toBe(160)
    expect(find(result, 'right').y).toBe(160)
    expect(find(result, 'bottom').y).toBe(270)
  })

  it('preserves chain order when a large expansion crosses several reversed input items', () => {
    const before = layout([
      item('last', 0, 60, 20, 20),
      item('middle', 0, 40, 20, 20),
      item('next', 0, 20, 20, 20),
      item('active', 0, 0, 20, 20),
    ])
    const result = solve(before, 's', 0, 80, { gap: 0 })
    valid(result, 0)
    expect(result.layout.items.map((entry) => entry.id)).toEqual(
      before.items.map((entry) => entry.id),
    )
    expect(find(result, 'next').y).toBe(100)
    expect(find(result, 'middle').y).toBe(120)
    expect(find(result, 'last').y).toBe(140)
  })

  it('handles a requested rectangle without an explicit edge', () => {
    const result = resizeItem({
      layout: layout([item('active', 0, 0), item('next', 0, 110)]),
      itemId: 'active',
      rect: { h: 150 },
      options: { gap: 10, snap: false, resizeStrategy: 'push' },
    })
    valid(result)
    expect(find(result, 'next').y).toBe(160)
  })

  it('moves fixed-size neighbors without changing their pinned dimensions', () => {
    const next = {
      ...item('next', 0, 110),
      sizeMode: 'fixed' as const,
      fixedWidth: 100,
      fixedHeight: 100,
    }
    const result = solve(layout([item('active', 0, 0), next]), 's', 0, 40)
    valid(result)
    expect(find(result, 'next')).toMatchObject({ y: 150, w: 100, h: 100, sizeMode: 'fixed' })
  })

  it.each(['direct', 'chain', 'bounded'] as const)('rejects atomically at a %s wall', (kind) => {
    const next = item('next', 0, 110)
    const last = item('last', 0, 220)
    if (kind === 'direct') next.policy = { movement: 'locked' }
    if (kind === 'chain') last.policy = { movement: 'locked' }
    const before = layout([item('active', 0, 0), next, last], kind === 'bounded')
    if (kind === 'bounded') before.canvas.height = 320
    const result = solve(before, 's', 0, 40)
    expect(result.accepted).toBe(false)
    expect(result.layout).toEqual(before)
    expect(result.shiftedSiblings).toBe(false)
  })

  it('extends a scrollable chain below the viewport', () => {
    const before = layout([item('active', 0, 0), item('next', 0, 110)])
    before.canvas.height = 210
    const result = solve(before, 's', 0, 400)
    valid(result)
    expect(find(result, 'next').y).toBe(510)
    expect(fitCanvasToContent(result.layout.canvas, result.layout.items).height).toBe(610)
  })

  it('follows adjacent chains on contraction and leaves authored whitespace intact', () => {
    const before = layout([
      item('active', 0, 0, 100, 200),
      item('next', 0, 210),
      item('last', 0, 320),
      item('separated', 0, 500),
      item('parallel', 200, 210),
    ])
    const result = solve(before, 's', 0, -50)
    valid(result)
    expect(find(result, 'next').y).toBe(160)
    expect(find(result, 'last').y).toBe(270)
    expect(find(result, 'separated').y).toBe(500)
    expect(find(result, 'parallel').y).toBe(210)
  })

  it.each([
    ['n', 0, 40, item('next', 200, 90), { x: 200, y: 130 }],
    ['e', -40, 0, item('next', 310, 200), { x: 270, y: 200 }],
    ['w', 40, 0, item('next', 90, 200), { x: 130, y: 200 }],
  ] as const)('follows contraction at %s', (edge, dx, dy, next, expected) => {
    const result = solve(layout([item('active', 200, 200), next]), edge, dx, dy)
    valid(result)
    expect(find(result, 'next')).toMatchObject(expected)
  })

  it('disables following without disabling collision pushes', () => {
    const before = layout([item('active', 0, 0), item('next', 0, 110)])
    const shrink = solve(before, 's', 0, -40, { followOnShrink: false })
    valid(shrink)
    expect(find(shrink, 'next').y).toBe(110)
    const grow = solve(before, 's', 0, 40, { followOnShrink: false })
    valid(grow)
    expect(find(grow, 'next').y).toBe(150)
  })

  it('does not pull a locked branch or followers beyond that branch', () => {
    const next = { ...item('next', 0, 210), policy: { movement: 'locked' as const } }
    const result = solve(
      layout([item('active', 0, 0, 100, 200), next, item('last', 0, 320)]),
      's',
      0,
      -50,
    )
    valid(result)
    expect(find(result, 'next').y).toBe(210)
    expect(find(result, 'last').y).toBe(320)
  })

  it('keeps a following branch in place when an unrelated wall blocks it', () => {
    const result = solve(
      layout([
        item('active', 0, 0, 100, 200),
        item('next', 0, 210, 210),
        { ...item('wall', 110, 0, 100, 200), policy: { movement: 'locked' as const } },
        item('last', 0, 320, 210),
      ]),
      's',
      0,
      -50,
    )
    valid(result)
    expect(find(result, 'next').y).toBe(210)
    expect(find(result, 'last').y).toBe(320)
  })

  it('ignores ghost siblings and does not displace solids when resizing a ghost', () => {
    const ghost = { ...item('ghost', 0, 110), policy: { collision: 'ignore' as const } }
    const result = solve(layout([item('active', 0, 0), ghost]), 's', 0, 100)
    valid(result)
    expect(find(result, 'ghost')).toEqual(ghost)
    const active = { ...item('active', 0, 0), policy: { collision: 'ignore' as const } }
    const ignored = solve(layout([active, item('next', 0, 110)]), 's', 0, 100)
    valid(ignored)
    expect(find(ignored, 'next').y).toBe(110)
  })

  it.each(['push', 'block'] as const)('preserves gap-only collisions with %s', (resizeStrategy) => {
    const before = layout([item('active', 0, 0), item('next', 0, 110)])
    const result = solve(before, 's', 0, 5, { resizeStrategy })
    if (resizeStrategy === 'block') {
      expect(result.accepted).toBe(false)
      expect(result.layout).toEqual(before)
    } else {
      valid(result)
      expect(find(result, 'next').y).toBe(115)
    }
  })

  it('retains the legacy overlap-only gate in shrink mode', () => {
    const before = layout([item('active', 0, 0), item('next', 0, 110)])
    const result = solve(before, 's', 0, 5, { resizeStrategy: 'shrink' })
    expect(result.accepted).toBe(true)
    expect(find(result, 'next')).toEqual(before.items[1])
  })

  it('block mode allows free resizing and never moves neighbors or follows shrink', () => {
    const before = layout([item('active', 0, 0), item('next', 0, 110)])
    const result = solve(before, 's', 0, -40, { resizeStrategy: 'block' })
    valid(result)
    expect(find(result, 'next')).toEqual(before.items[1])
  })

  it('push keeps valid row/column chains valid through growth and contraction', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 24 }),
        fc.integer({ min: 20, max: 120 }),
        fc.integer({ min: 2, max: 8 }),
        fc.integer({ min: -19, max: 150 }),
        fc.boolean(),
        fc.boolean(),
        (gap, size, count, delta, horizontal, reverse) => {
          const items = Array.from({ length: count }, (_, index) =>
            item(
              index ? `next-${index}` : 'active',
              horizontal ? index * (size + gap) : 0,
              horizontal ? 0 : index * (size + gap),
              size,
              size,
            ),
          )
          const before = layout(reverse ? items.toReversed() : items)
          before.canvas.width = 3000
          const result = solve(
            before,
            horizontal ? 'e' : 's',
            horizontal ? delta : 0,
            horizontal ? 0 : delta,
            { gap },
          )
          valid(result, gap)
          for (const entry of result.layout.items.filter((entry) => entry.id !== 'active')) {
            expect(entry.w).toBe(size)
            expect(entry.h).toBe(size)
            const index = Number(entry.id.slice('next-'.length))
            expect(horizontal ? entry.x : entry.y).toBe(index * (size + gap) + delta)
          }
        },
      ),
      { numRuns: 300 },
    )
  })
})
