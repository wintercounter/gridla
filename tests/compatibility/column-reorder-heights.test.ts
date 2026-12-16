import { describe, expect, it } from 'bun:test'
import * as fc from 'fast-check'
import { createItem, moveItem, type GridItem, type GridLayout } from 'gridla'

function stack(heights = [48, 60, 3350], gaps = [8, 8], top = 0, bounded = false): GridLayout {
  let y = top
  const items = heights.map((h, index) => {
    const item = createItem(
      ['title', 'composer', 'feed'][index],
      { w: 700, h, minH: 1, minW: 1 },
      0,
      y,
    )
    y += h + (gaps[index] ?? 0)
    return item
  })
  return {
    canvas: {
      width: 700,
      height: y,
      heightMode: bounded ? 'bounded' : 'scrollable',
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    items,
  }
}
const move = (layout: GridLayout, itemId: string, y: number, x = 0) =>
  moveItem({ layout, itemId, position: { x, y }, options: { gap: 8, snap: false } })
const order = (items: readonly GridItem[]) =>
  [...items].sort((a, b) => a.y - b.y).map((item) => item.id)
function sameSizes(before: GridLayout, after: GridLayout) {
  for (const original of before.items) {
    const item = after.items.find((candidate) => candidate.id === original.id)!
    expect([item.w, item.h]).toEqual([original.w, original.h])
  }
}
function slots(layout: GridLayout) {
  const items = [...layout.items].sort((a, b) => a.y - b.y)
  return items.slice(1).map((item, index) => item.y - items[index].y - items[index].h)
}

describe('height-preserving column reorder', () => {
  for (const bounded of [false, true])
    it(`preserves 48/60/3350 title/composer/feed sizes and the column extent (${bounded ? 'bounded' : 'scrollable'})`, () => {
      const layout = stack(undefined, undefined, 0, bounded),
        before = structuredClone(layout)
      const result = move(layout, 'title', 100)
      expect(result.accepted).toBe(true)
      expect(result.strategy).toBe('reorder-column')
      expect(order(result.layout.items)).toEqual(['composer', 'title', 'feed'])
      sameSizes(layout, result.layout)
      expect(slots(result.layout)).toEqual([8, 8])
      expect(result.layout.items.find((item) => item.id === 'feed')!.y).toBe(124)
      expect(result.layout.canvas).toEqual(layout.canvas)
      expect(layout).toEqual(before)
    })
  it('keeps the existing small-title midpoint threshold and prevents an early reverse push from swapping it', () => {
    const layout = stack()
    for (const y of [1, 20, 61]) {
      const result = move(layout, 'title', y)
      expect(result.strategy).not.toBe('reorder-column')
      expect(order(result.layout.items)).toEqual(['title', 'composer', 'feed'])
      sameSizes(layout, result.layout)
    }
    const reordered = move(layout, 'title', 62)
    expect(reordered.strategy).toBe('reorder-column')
    expect(order(reordered.layout.items)).toEqual(['composer', 'title', 'feed'])
    for (const y of [67, 48, 6]) {
      const result = move(reordered.layout, 'title', y)
      expect(result.strategy).not.toBe('reorder-column')
      expect(order(result.layout.items)).toEqual(['composer', 'title', 'feed'])
      sameSizes(layout, result.layout)
    }
    const reversed = move(reordered.layout, 'title', 5)
    expect(reversed.strategy).toBe('reorder-column')
    expect(order(reversed.layout.items)).toEqual(['title', 'composer', 'feed'])
    sameSizes(layout, reversed.layout)
  })
  it('caps the taller-item crossing distance so a long feed can move back above the composer without hitting the canvas top', () => {
    const layout = stack(undefined, undefined, 100)
    for (const y of [223, 180, 156]) {
      const result = move(layout, 'feed', y)
      expect(result.strategy).not.toBe('reorder-column')
      expect(order(result.layout.items)).toEqual(['title', 'composer', 'feed'])
      sameSizes(layout, result.layout)
    }
    const result = move(layout, 'feed', 155)
    expect(result.strategy).toBe('reorder-column')
    expect(order(result.layout.items)).toEqual(['title', 'feed', 'composer'])
    sameSizes(layout, result.layout)
    expect(slots(result.layout)).toEqual([8, 8])
    expect(result.layout.items.find((item) => item.id === 'title')!.y).toBe(100)
  })
  it('does not send an upward nudge to the end just because a tall item is near the bounded canvas bottom', () => {
    const layout = stack(undefined, undefined, 0, true)
    const result = move(layout, 'feed', 123)
    expect(order(result.layout.items)).toEqual(['title', 'composer', 'feed'])
    sameSizes(layout, result.layout)
  })
  for (const gaps of [
    [24, 48],
    [2, 4],
  ])
    it(`retains authored gap slots ${gaps.join('/')} instead of distributing height or normalizing gaps`, () => {
      const layout = stack(undefined, gaps, 100)
      const result = move(layout, 'title', 220)
      expect(result.strategy).toBe('reorder-column')
      expect(order(result.layout.items)).toEqual(['composer', 'title', 'feed'])
      expect(slots(result.layout)).toEqual(gaps)
      sameSizes(layout, result.layout)
      expect(Math.max(...result.layout.items.map((item) => item.y + item.h))).toBe(
        layout.canvas.height,
      )
    })
  it('leaves horizontal movement available without column ordering or height changes', () => {
    const layout = stack()
    layout.canvas.width = 1600
    const result = move(layout, 'composer', 56, 800)
    expect(result.accepted).toBe(true)
    expect(result.strategy).not.toBe('reorder-column')
    expect(result.item.x).toBe(800)
    expect(result.item.y).toBe(56)
    expect(order(result.layout.items)).toEqual(order(layout.items))
    sameSizes(layout, result.layout)
  })
  it('preserves arbitrary authored heights and gap slots when moving a flexible title past the composer midpoint', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.integer({ min: 1, max: 400 }),
          fc.integer({ min: 1, max: 400 }),
          fc.integer({ min: 1, max: 4000 }),
        ),
        fc.tuple(fc.integer({ min: 8, max: 60 }), fc.integer({ min: 8, max: 60 })),
        (heights, gaps) => {
          const layout = stack(heights, gaps, 30)
          const composer = layout.items[1]
          const y =
            composer.y + composer.h / 2 - heights[0] + Math.min(heights[0], composer.h) / 2 + 1
          const result = move(layout, 'title', y)
          expect(result.accepted).toBe(true)
          expect(result.strategy).toBe('reorder-column')
          sameSizes(layout, result.layout)
          expect(slots(result.layout)).toEqual(gaps)
          expect(order(result.layout.items)).toEqual(['composer', 'title', 'feed'])
        },
      ),
      { numRuns: 100 },
    )
  })
})
