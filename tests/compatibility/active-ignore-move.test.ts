import { describe, expect, it } from 'bun:test'
import { createItem, moveItem, type GridLayout } from 'gridla'

function fixture(heightMode: 'bounded' | 'scrollable' = 'bounded'): GridLayout {
  return {
    canvas: {
      width: 700,
      height: 336,
      heightMode,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    items: [
      createItem('banner', { w: 700, h: 144 }, 0, 0),
      {
        ...createItem('portrait', { w: 84, h: 84 }, 0, 96),
        policy: { collision: 'ignore' },
        sizeMode: 'fixed',
      },
      { ...createItem('identity', { w: 700, h: 100 }, 0, 196), policy: { movement: 'locked' } },
    ],
  }
}

describe('moving an active collision-ignored item', () => {
  it('moves smoothly across overlapping solids without pushing, swapping or resizing siblings', () => {
    for (const heightMode of ['bounded', 'scrollable'] as const) {
      const layout = fixture(heightMode),
        before = structuredClone(layout)
      for (const x of [1, 4, 100, 200, 307, 308, 309, 500, 616]) {
        const result = moveItem({
          layout,
          itemId: 'portrait',
          position: { x, y: 96 },
          options: { snap: false, gap: 16 },
        })
        expect(result.accepted).toBe(true)
        expect(result.item).toEqual({ ...layout.items[1], x })
        expect(result.shiftedSiblings).toBe(false)
        expect(result.layout.items.filter((item) => item.id !== 'portrait')).toEqual(
          layout.items.filter((item) => item.id !== 'portrait'),
        )
      }
      expect(layout).toEqual(before)
    }
  })

  it('can overlap locked items and still clamps to canvas bounds', () => {
    const layout = fixture()
    const result = moveItem({
      layout,
      itemId: 'portrait',
      position: { x: 900, y: 900 },
      options: { snap: false },
    })
    expect(result.accepted).toBe(true)
    expect(result.item).toEqual({ ...layout.items[1], x: 616, y: 252 })
    expect(result.layout.items[2]).toEqual(layout.items[2])
  })

  it('retains optional edge snapping without moving siblings', () => {
    const layout = fixture()
    const result = moveItem({
      layout,
      itemId: 'portrait',
      position: { x: 610, y: 190 },
      options: { snap: true, gap: 0 },
    })
    expect(result.accepted).toBe(true)
    expect(result.item.x).toBe(616)
    expect(result.item.y).toBe(196)
    expect(result.layout.items.filter((item) => item.id !== 'portrait')).toEqual(
      layout.items.filter((item) => item.id !== 'portrait'),
    )
  })
})
