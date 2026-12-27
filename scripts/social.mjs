// Makes docs/social.png, the picture that appears when someone shares the link. Needs `npm run preview` running.
import { chromium } from '@playwright/test'

const b = await chromium.launch({
  channel: process.env.E2E_CHANNEL || undefined,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'],
})
const p = await b.newPage({
  viewport: { width: 1780, height: 640 },
  colorScheme: 'dark',
  deviceScaleFactor: 1,
})
await p.goto('http://localhost:4183/')
await p.waitForSelector('[data-phase=hall]')
await p.locator('[data-door="1"]').hover()
await p.waitForTimeout(1200)
await p.evaluate(() => {
  document.querySelector('main').style.visibility = 'hidden'
  const words = document.createElement('div')
  words.innerHTML =
    '<div style="font-size:104px;font-weight:600;letter-spacing:-.03em;line-height:1">Rooms</div>' +
    '<div style="margin-top:22px;font-size:32px;line-height:1.35;color:var(--quiet);text-wrap:balance">Leave a room and come back to it exactly as it was.</div>'
  words.style.cssText = 'position:fixed;left:76px;top:50%;width:440px;translate:0 -58%'
  document.body.append(words)
})
await p.waitForTimeout(300)
await p.screenshot({ path: 'docs/social.png', clip: { x: 0, y: 0, width: 1280, height: 640 } }) // doors to the right, words to the left
await b.close()
