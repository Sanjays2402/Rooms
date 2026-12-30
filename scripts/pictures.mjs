// Takes the pictures in the README from the browser preview. Run: npm run pictures (after npm run build)
import { mkdirSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from '@playwright/test'

const size = { width: 1440, height: 900 },
  note = 'Boss fight next. Bring potions, ask Dev to join.'
mkdirSync('docs', { recursive: true })
rmSync('shots/walk', { recursive: true, force: true })
mkdirSync('shots/walk', { recursive: true })
const b = await chromium.launch({
  channel: process.env.E2E_CHANNEL || undefined,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'],
})
async function open(colorScheme, query = `?note=${encodeURIComponent(note)}`) {
  const page = await b.newPage({ viewport: size, colorScheme })
  await page.clock.install()
  await page.goto('http://localhost:4183/' + query)
  await page.clock.runFor(1500)
  await page.waitForSelector('[data-phase=hall]')
  await page.clock.runFor(1200)
  await page.mouse.move(5, 5)
  return page
}
const shoot = async (page, name) => {
  await page.clock.runFor(1200)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `docs/${name}.jpg`, quality: 88 })
  await page.close()
}

await Promise.all([
  open('dark', `?time&note=${encodeURIComponent(note)}`).then(async (p) => {
    await p.getByLabel(/A note for/).fill('Send the invoice to Meera')
    await p.getByLabel(/A note for/).blur()
    await shoot(p, 'hallway')
  }),
  open('light').then(async (p) => {
    await p.locator('[data-door="1"]').hover()
    await shoot(p, 'day')
  }),
  open('dark', `?more=2&note=${encodeURIComponent(note)}`).then(async (p) => {
    await p.getByRole('button', { name: 'Take Mail with you' }).click()
    await p.mouse.move(5, 5)
    await shoot(p, 'four-rooms')
  }),
  open('dark').then(async (p) => {
    await p.getByRole('button', { name: 'Arrange It' }).click()
    await p.clock.runFor(600)
    await p.getByRole('radio', { name: 'Reef' }).click()
    await shoot(p, 'arrange')
  }),
  open('dark').then(async (p) => {
    await p.getByRole('button', { name: 'Arrange It' }).click()
    await p.clock.runFor(600)
    for (const name of ['Add a File', 'Add a Folder']) await p.getByRole('button', { name }).click()
    await p.getByRole('button', { name: 'Add a Link' }).click()
    await p.getByRole('textbox', { name: 'Web address' }).fill('music.example.com')
    await p.keyboard.press('Enter')
    await p
      .getByRole('heading', { name: 'Opens with the Room' })
      .evaluate((h) => h.scrollIntoView({ block: 'start' }))
    await p.mouse.move(5, 5)
    await shoot(p, 'opens')
  }),
  open('dark', `?more=1&note=${encodeURIComponent(note)}`).then(async (p) => {
    await p.getByRole('button', { name: 'Arrange It' }).click()
    await p.clock.runFor(600)
    await p.getByRole('switch', { name: 'Keep this room private' }).click()
    await p.keyboard.press('Escape')
    await p.mouse.move(5, 5)
    await shoot(p, 'private')
  }),
  open('light', '?time&more=1').then(async (p) => {
    await p.getByRole('button', { name: 'Settings' }).click()
    await p.clock.runFor(600)
    await p.getByRole('table').evaluate((t) => {
      const list = t.closest('.overflow-y-auto') // only the list, or the panel's title goes too
      list.scrollTop += t.getBoundingClientRect().top - list.getBoundingClientRect().top - 260
    })
    await shoot(p, 'week')
  }),
  open('dark', '?more=1').then(async (p) => {
    await p.keyboard.type('i')
    await shoot(p, 'find')
  }),
])

// The walk, one frame at a time, so that it is smooth whatever this computer is doing.
const p = await open('dark')
await p.clock.pauseAt(new Date(Date.now() + 60_000))
await p.clock.runFor(500)
let n = 0
const frame = async () => p.screenshot({ path: `shots/walk/${String(n++).padStart(3, '0')}.png` })
const roll = async (frames) => {
  for (let i = 0; i < frames; i++) {
    await p.clock.runFor(40)
    await frame()
  }
}
await frame()
await p.locator('[data-door="1"]').hover()
await roll(18)
await p.getByRole('button', { name: 'Enter Game', exact: true }).click()
await roll(24)
await b.close()
execFileSync('python', ['scripts/pictures.py'], { stdio: 'inherit' })
