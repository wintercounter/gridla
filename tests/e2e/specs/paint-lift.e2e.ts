import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { expect, test, type Page } from '@playwright/test'
import type { GridHandle } from 'gridla/dom'

declare global {
  interface Window {
    __gridlaPaint: {
      ready: boolean
      original: HTMLElement
      originalParent: HTMLElement
      source: GridHandle
    }
  }
}

const html = `<!doctype html><meta charset="utf-8"><style>
::backdrop { background:red; }
body { margin:20px; font:18px Georgia; color:rgb(24,38,57); }
#scaled { transform:scale(1.25,.8);transform-origin:0 0;width:400px; }
#clip { width:400px;height:240px;overflow:auto;contain:layout; }
#target-host { position:absolute;left:650px;top:80px;width:400px;height:600px; }
[data-gridla-item] { background:rgb(181,218,237);border-top:3px solid red;border-right:5px dotted blue;border-bottom:7px dashed green;border-left:9px solid purple;padding:11px; }
#inner { height:30px;overflow:auto; }
</style><div id="scaled"><div id="clip"><div id="source"></div></div></div><div id="target-host"><div id="target"></div></div><button id="after">After</button>
<script type="module">
import {mountGrid,createTransferScope} from '/dom.js';import {createItem} from '/index.js';
const scope=createTransferScope();const layout={canvas:{width:400,height:600,padding:{top:0,right:0,bottom:0,left:0},heightMode:'scrollable'},items:[createItem('held',{w:300,h:150},20,220)]};
window.changes=[];window.source=mountGrid(document.querySelector('#source'),{id:'source',defaultLayout:layout,responsive:false,liftOnMove:true,scope,preview:true,renderItem(_item,node){if(node.firstChild)return;node.innerHTML='<input aria-label="Retained input" value="original"><div id="inner"><div style="height:200px">Nested scroller</div></div>';}});
window.target=mountGrid(document.querySelector('#target'),{id:'target',defaultLayout:{...layout,items:[]},responsive:false,scope,preview:true,onCommit(change){window.changes.push(change)}});
window.original=document.querySelector('[data-gridla-item="held"]');window.originalParent=window.original.parentElement;
document.querySelector('#clip').scrollTop=180;document.querySelector('#inner').scrollTop=70;
document.querySelector('#after').onclick=()=>document.body.dataset.clicked='yes';window.__gridlaPaint={ready:true,original:window.original,originalParent:window.originalParent,source:window.source};
</script>`

test.beforeEach(async ({ page }) => {
  await page.route('http://paint.test/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
    if (!/^\/[\w.-]+\.js$/.test(pathname)) return route.abort()
    return route.fulfill({
      contentType: 'text/javascript',
      body: await readFile(resolve('packages/gridla/dist', pathname.slice(1))),
    })
  })
  await page.goto('http://paint.test/')
  await page.waitForFunction(() => window.__gridlaPaint.ready)
})

async function press(page: Page) {
  const item = page.locator('[data-gridla-item="held"]')
  const before = (await item.boundingBox())!
  const start = { x: before.x + 30, y: before.y + 25 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  return { item, before, start }
}

test('scaled held paint preserves DOM, appearance, scroll and cancel cleanup', async ({ page }) => {
  const input = page.getByRole('textbox')
  await input.fill('Retained authored state')
  const initial = await page.evaluate(() => {
    const e = window.__gridlaPaint.original as HTMLElement
    const s = getComputedStyle(e)
    return {
      style: e.getAttribute('style'),
      font: s.font,
      border: [s.borderTop, s.borderRight, s.borderBottom, s.borderLeft],
      background: s.background,
      source: document.querySelector('#clip')!.scrollTop,
      inner: document.querySelector('#inner')!.scrollTop,
    }
  })
  const { item, before, start } = await press(page)
  const focused = await page.evaluate(() => document.activeElement?.tagName)
  await page.mouse.move(start.x + 8, start.y + 8)
  await expect(item).toHaveAttribute('popover', 'manual')
  expect(await item.evaluate((e) => getComputedStyle(e, '::backdrop').display)).toBe('none')
  await page.mouse.move(900, 450, { steps: 10 })
  const held = (await item.boundingBox())!
  expect(held.x).toBeCloseTo(before.x + 900 - start.x, 3)
  expect(held.y).toBeCloseTo(before.y + 450 - start.y, 3)
  expect(held.width).toBeCloseTo(before.width, 3)
  expect(held.height).toBeCloseTo(before.height, 3)
  const during = await page.evaluate(() => {
    const e = window.__gridlaPaint.original as HTMLElement
    const s = getComputedStyle(e)
    return {
      same:
        e === document.querySelector('[data-gridla-item="held"]') &&
        e.parentElement === window.__gridlaPaint.originalParent,
      open: e.matches(':popover-open'),
      font: s.font,
      border: [s.borderTop, s.borderRight, s.borderBottom, s.borderLeft],
      background: s.background,
      source: document.querySelector('#clip')!.scrollTop,
      inner: document.querySelector('#inner')!.scrollTop,
      hit: e.contains(document.elementFromPoint(900, 450)),
    }
  })
  expect(during).toEqual({
    same: true,
    open: true,
    font: initial.font,
    border: initial.border,
    background: initial.background,
    source: initial.source,
    inner: initial.inner,
    hit: false,
  })
  await expect(input).toHaveValue('Retained authored state')
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(focused)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await item.boundingBox()).toEqual(before)
  await expect(item).not.toHaveAttribute('popover')
  await expect(item).not.toHaveAttribute('data-gridla-paint-lift')
  expect(await item.getAttribute('style')).toBe(initial.style)
  expect(await page.locator('style').count()).toBe(1)
  await page.getByRole('button', { name: 'After', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-clicked', 'yes')
})

test('canceled native opening falls back without leaving attributes or styles', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.__gridlaPaint.original.addEventListener('beforetoggle', (e: Event) => e.preventDefault())
  })
  const { item, start } = await press(page)
  await page.mouse.move(start.x + 20, start.y + 20)
  await expect(item).not.toHaveAttribute('popover')
  await expect(item).not.toHaveAttribute('data-gridla-paint-lift')
  expect(await page.locator('style').count()).toBe(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

test('accepted cross-canvas transfer cleans lifted paint before commit', async ({ page }) => {
  const { item, start } = await press(page)
  await page.mouse.move(start.x + 10, start.y + 10)
  await expect(item).toHaveAttribute('popover', 'manual')
  await page.mouse.move(740, 180, { steps: 12 })
  await page.mouse.up()
  await expect(page.locator('#target [data-gridla-item="held"]')).toBeVisible()
  await expect(page.locator('[data-gridla-paint-lift]')).toHaveCount(0)
  expect(await page.locator('style').count()).toBe(1)
})

test('ordinary rendering remains the default and option can be disabled', async ({ page }) => {
  await page.evaluate(() => window.__gridlaPaint.source.setOptions({ liftOnMove: false }))
  const { item, start } = await press(page)
  await page.mouse.move(start.x + 20, start.y + 20)
  await expect(item).not.toHaveAttribute('popover')
  await expect(page.locator('[data-gridla-paint-lift]')).toHaveCount(0)
  expect(await page.locator('style').count()).toBe(1)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

for (const context of ['zoom', 'shadow', 'autofocus'] as const) {
  test(`unsupported ${context} preserves ordinary rendering without mutation`, async ({ page }) => {
    await page.evaluate((context) => {
      if (context === 'zoom') (document.querySelector('#scaled') as HTMLElement).style.zoom = '1.25'
      if (context === 'shadow') {
        const host = document.createElement('div')
        document.body.prepend(host)
        host.attachShadow({ mode: 'open' }).append(document.querySelector('#source')!)
      }
      if (context === 'autofocus') {
        const input = document.createElement('input')
        input.autofocus = true
        window.__gridlaPaint.original.append(input)
      }
    }, context)
    const { item, start } = await press(page)
    await page.mouse.move(start.x + 20, start.y + 20)
    await expect(item).not.toHaveAttribute('popover')
    await expect(item).not.toHaveAttribute('data-gridla-paint-lift')
    expect(await page.locator('style').count()).toBe(1)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  })
}

test('authored beforetoggle focus handling is preserved', async ({ page }) => {
  await page.evaluate(() =>
    window.__gridlaPaint.original.addEventListener('beforetoggle', (event) => {
      if ((event as ToggleEvent).newState === 'open')
        (document.querySelector('#after') as HTMLButtonElement).focus()
    }),
  )
  const { item, start } = await press(page)
  await page.mouse.move(start.x + 20, start.y + 20)
  await expect(item).toHaveAttribute('popover', 'manual')
  await expect(page.getByRole('button', { name: 'After', exact: true })).toBeFocused()
  await page.mouse.up()
  await expect(item).not.toHaveAttribute('popover')
})
