import type { GridPoint } from '../core'

let nextId = 0
const ATTRIBUTE = 'data-gridla-paint-lift'

/** A gesture-scoped top-layer paint session. The item never changes DOM parents. */
export type PaintLift = {
  update: (client: GridPoint) => void
  destroy: () => void
}

/**
 * Lift the original item through a manual popover. Unsupported browsers and
 * existing popovers keep ordinary rendering. Complex ancestor effects cannot
 * be reproduced faithfully outside their paint context, so those also opt out.
 */
export function liftItemPaint(element: HTMLElement, client: GridPoint): PaintLift | null {
  const doc = element.ownerDocument
  const win = doc.defaultView
  if (
    !win ||
    !element.isConnected ||
    element.getRootNode() !== doc ||
    element.hasAttribute('autofocus') ||
    element.querySelector('[autofocus]') !== null ||
    typeof element.showPopover !== 'function' ||
    element.hasAttribute('popover') ||
    element.hasAttribute(ATTRIBUTE)
  )
    return null

  const modal = doc.querySelector(':modal')
  if (modal && !modal.contains(element)) return null
  // Translation and positive axis-aligned scaling are preserved by measured
  // viewport scale. Rotation, perspective and ancestor compositing effects need
  // a different paint context; keep the existing rendering in those cases.
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.assignedSlot) return null
    const style = win.getComputedStyle(ancestor)
    if (style.zoom && style.zoom !== 'normal' && Number(style.zoom) !== 1) return null
    if (style.perspective !== 'none') return null
    if (
      ancestor !== element &&
      (style.filter !== 'none' || style.backdropFilter !== 'none' || Number(style.opacity) !== 1)
    )
      return null
    if (style.rotate && style.rotate !== 'none' && style.rotate !== '0deg') return null
    if (
      style.scale &&
      style.scale !== 'none' &&
      style.scale.split(' ').some((value) => Number.parseFloat(value) <= 0)
    )
      return null
    if (style.transform !== 'none') {
      const matrix = new win.DOMMatrixReadOnly(style.transform)
      if (!matrix.is2D || matrix.b !== 0 || matrix.c !== 0 || matrix.a <= 0 || matrix.d <= 0)
        return null
    }
  }

  const rect = element.getBoundingClientRect()
  const computed = win.getComputedStyle(element)
  const width = Number.parseFloat(computed.width)
  const height = Number.parseFloat(computed.height)
  if (
    !(width > 0 && height > 0 && rect.width > 0 && rect.height > 0) ||
    computed.boxSizing !== 'border-box'
  )
    return null
  const offset = { x: client.x - rect.left, y: client.y - rect.top }
  const styleElement = doc.createElement('style')
  const id = String(++nextId)
  styleElement.textContent = `[${ATTRIBUTE}="${id}"] {} [${ATTRIBUTE}="${id}"] * { pointer-events: none !important; } [${ATTRIBUTE}="${id}"]::backdrop { display: none !important; }`
  doc.head.append(styleElement)
  const rule = styleElement.sheet?.cssRules[0]
  if (!(rule instanceof win.CSSStyleRule)) {
    styleElement.remove()
    return null
  }
  const style = rule.style
  const values: Record<string, string> = {
    position: 'fixed',
    inset: 'auto',
    margin: '0px',
    width: `${width}px`,
    height: `${height}px`,
    'min-width': '0px',
    'min-height': '0px',
    'max-width': 'none',
    'max-height': 'none',
    'box-sizing': 'border-box',
    transform: `scale(${rect.width / width}, ${rect.height / height})`,
    'transform-origin': '0px 0px',
    translate: 'none',
    rotate: 'none',
    scale: 'none',
    transition: 'none',
    animation: 'none',
    'pointer-events': 'none',
    // Neutralize only the browser's popover defaults; inherited styles and all
    // authored DOM/content stay in place, including nested scrolling widgets.
    display: computed.display,

    'background-color': computed.backgroundColor,
    color: computed.color,
    'overflow-x': computed.overflowX,
    'overflow-y': computed.overflowY,
  }
  for (const side of ['top', 'right', 'bottom', 'left']) {
    values[`padding-${side}`] = computed.getPropertyValue(`padding-${side}`)
    for (const part of ['width', 'style', 'color']) {
      const property = `border-${side}-${part}`
      values[property] = computed.getPropertyValue(property)
    }
  }
  if (
    Object.keys(values).some(
      (property) => element.style.getPropertyPriority(property) === 'important',
    )
  ) {
    styleElement.remove()
    return null
  }
  for (const [property, value] of Object.entries(values))
    style.setProperty(property, value, 'important')
  const update = (point: GridPoint) => {
    style.setProperty('left', `${point.x - offset.x}px`, 'important')
    style.setProperty('top', `${point.y - offset.y}px`, 'important')
  }
  update(client)
  element.setAttribute(ATTRIBUTE, id)
  element.setAttribute('popover', 'manual')
  try {
    element.showPopover()
    if (!element.matches(':popover-open')) throw new Error('Popover opening was canceled')
  } catch {
    element.removeAttribute('popover')
    element.removeAttribute(ATTRIBUTE)
    styleElement.remove()
    return null
  }
  // Autofocus contexts opted out above. Leave intentional focus changes in
  // authored beforetoggle handlers untouched; ordinary manual opening is inert.
  let destroyed = false
  return {
    update,
    destroy() {
      if (destroyed) return
      destroyed = true
      try {
        element.hidePopover()
      } catch {
        /* Detached items may already be closed. */
      }
      element.removeAttribute('popover')
      element.removeAttribute(ATTRIBUTE)
      styleElement.remove()
    },
  }
}
