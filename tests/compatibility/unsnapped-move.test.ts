import { describe, expect, it } from 'bun:test'
import { createItem, moveItem, type GridLayout } from 'gridla'

function fixture(): GridLayout {
  return {
    canvas: {
      width: 800,
      height: 600,
      heightMode: 'bounded',
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    items: [
      createItem('active', { w: 100, h: 100 }, 100, 100),
      createItem('neighbor', { w: 100, h: 100 }, 500, 300),
    ],
  }
}

describe('moveItem origin snapping', () => {
  it('honors every 1–4px move on either axis and diagonally when snapping is disabled', () => {
    const layout = fixture()
    for (const distance of [1, 2, 3, 4])
      for (const direction of [-1, 1]) {
        for (const [dx, dy] of [
          [distance * direction, 0],
          [0, distance * direction],
          [distance * direction, distance * direction],
        ]) {
          const result = moveItem({
            layout,
            itemId: 'active',
            position: { x: 100 + dx, y: 100 + dy },
            options: { snap: false },
          })
          expect(result.accepted).toBe(true)
          expect(result.item.x).toBe(100 + dx)
          expect(result.item.y).toBe(100 + dy)
          expect(result.layout.items.find((item) => item.id === 'neighbor')).toEqual(
            layout.items[1],
          )
        }
      }
    expect(layout.items[0].x).toBe(100)
    expect(layout.items[0].y).toBe(100)
  })

  it('retains the four-pixel origin tolerance with default or explicitly enabled snapping', () => {
    for (const snap of [undefined, true])
      for (const distance of [1, 2, 3, 4]) {
        const layout = fixture()
        const result = moveItem({
          layout,
          itemId: 'active',
          position: { x: 100 + distance, y: 100 - distance },
          options: { snap },
        })
        expect(result.accepted).toBe(true)
        expect(result.strategy).toBe('origin')
        expect(result.item).toEqual(layout.items[0])
      }
  })

  it('keeps exact-origin drops accepted without snapping even for legacy gaps', () => {
    const layout = fixture()
    layout.items[1] = createItem('neighbor', { w: 100, h: 100 }, 200, 100)
    const result = moveItem({
      layout,
      itemId: 'active',
      position: { x: 100, y: 100 },
      options: { snap: false, gap: 12 },
    })
    expect(result.accepted).toBe(true)
    expect(result.strategy).toBe('origin')
    expect(result.layout).toEqual(layout)
  })

  it('still clamps a tiny unsnapped move to the canvas bounds', () => {
    const layout = fixture()
    layout.items[0] = createItem('active', { w: 100, h: 100 }, 0, 0)
    const result = moveItem({
      layout,
      itemId: 'active',
      position: { x: -1, y: -4 },
      options: { snap: false },
    })
    expect(result.accepted).toBe(true)
    expect(result.item.x).toBe(0)
    expect(result.item.y).toBe(0)
  })
})
