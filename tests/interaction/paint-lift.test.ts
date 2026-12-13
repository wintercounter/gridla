import { afterEach, describe, expect, it, spyOn } from 'bun:test'

import { liftItemPaint } from '../../packages/gridla/src/interaction/paint-lift'

const realComputed = window.getComputedStyle.bind(window)
let restoreComputed: (() => void) | null = null

afterEach(() => {
  restoreComputed?.()
  restoreComputed = null
  document.body.replaceChildren()
})

function fixture() {
  const parent = document.createElement('div')
  const item = document.createElement('div')
  parent.append(item)
  document.body.append(parent)
  item.style.cssText = 'box-sizing:border-box;width:100px;height:80px;color:red'
  const originalStyle = item.getAttribute('style')
  Object.defineProperty(item, 'getBoundingClientRect', {
    value: () => ({ left: 20, top: 40, width: 200, height: 120 }),
  })
  const spy = spyOn(window, 'getComputedStyle').mockImplementation((element) => {
    const result = realComputed(element)
    const defaults: Record<string, string> = {
      filter: 'none',
      backdropFilter: 'none',
      perspective: 'none',
      opacity: '1',
      transform: 'none',
      rotate: 'none',
    }
    return new Proxy(result, {
      get(target, key) {
        if (typeof key === 'string' && key in defaults) return defaults[key]
        const value = Reflect.get(target, key)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  })
  restoreComputed = () => spy.mockRestore()
  let open = false
  let hides = 0
  item.showPopover = () => {
    open = true
  }
  item.hidePopover = () => {
    open = false
    hides++
  }
  const originalMatches = item.matches.bind(item)
  item.matches = ((selector: string) =>
    selector === ':popover-open' ? open : originalMatches(selector)) as HTMLElement['matches']
  return { parent, item, originalStyle, hides: () => hides }
}

describe('opt-in held item paint', () => {
  it('keeps the original node/inline styles and cleans a scaled viewport session exactly once', () => {
    const { parent, item, originalStyle, hides } = fixture()
    const before = document.head.querySelectorAll('style').length
    const lift = liftItemPaint(item, { x: 50, y: 60 })
    expect(lift).not.toBeNull()
    expect(item.parentElement).toBe(parent)
    expect(item.getAttribute('popover')).toBe('manual')
    expect(item.getAttribute('style')).toBe(originalStyle)
    const sheet = document.head.querySelectorAll('style')[before]!.sheet!
    expect(sheet.cssRules[0]!.cssText).toContain('scale(2, 1.5)')
    lift!.update({ x: 130, y: 160 })
    expect(sheet.cssRules[0]!.cssText).toContain('left: 100px')
    expect(sheet.cssRules[0]!.cssText).toContain('top: 140px')
    lift!.destroy()
    lift!.destroy()
    expect(hides()).toBe(1)
    expect(item.hasAttribute('popover')).toBe(false)
    expect(item.hasAttribute('data-gridla-paint-lift')).toBe(false)
    expect(item.getAttribute('style')).toBe(originalStyle)
    expect(item.parentElement).toBe(parent)
    expect(document.head.querySelectorAll('style').length).toBe(before)
  })

  it('respects preexisting popovers and unsupported browsers without mutation', () => {
    const { item } = fixture()
    item.setAttribute('popover', 'auto')
    expect(liftItemPaint(item, { x: 0, y: 0 })).toBeNull()
    expect(item.getAttribute('popover')).toBe('auto')
    item.removeAttribute('popover')
    Object.defineProperty(item, 'showPopover', { value: undefined })
    expect(liftItemPaint(item, { x: 0, y: 0 })).toBeNull()
    expect(item.hasAttribute('popover')).toBe(false)
  })

  it('cleans up when beforetoggle cancels without a thrown showPopover error', () => {
    const { item } = fixture()
    item.showPopover = () => {}
    const before = document.head.querySelectorAll('style').length
    expect(liftItemPaint(item, { x: 0, y: 0 })).toBeNull()
    expect(item.hasAttribute('popover')).toBe(false)
    expect(item.hasAttribute('data-gridla-paint-lift')).toBe(false)
    expect(document.head.querySelectorAll('style').length).toBe(before)
  })
})
