// Drives the real app over real windows. It takes over the screen, so it only runs in CI.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

if (!process.env.CI) throw new Error('This moves every window on the screen, so it only runs in CI.')
mkdirSync('shots', { recursive: true })
const release = 'src-tauri/target/release',
  data = mkdtempSync(join(tmpdir(), 'rooms-')),
  wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const check = (what, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${detail}`)
  if (!ok) process.exitCode = 1
}
const ps = (script) =>
  execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim()
const photo = (name) =>
  ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b=[Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object Drawing.Bitmap $b.Width,$b.Height
[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save("$pwd\\shots\\${name}.png")`)

const panes = spawn(`${release}/examples/panes.exe`, { stdio: ['ignore', 'pipe', 'inherit'] })
let out = ''
panes.stdout.on('data', (d) => (out += d))
while (out.trim().split('\n').length < 5) await wait(50)
const handles = out.trim().split(/\s+/)
const shown = () =>
  +ps(`Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);'
(${handles.join(',')} | Where-Object { [U.W]::IsWindowVisible([IntPtr][long]$_) } | Measure-Object).Count`)

const app = spawn(`${release}/rooms.exe`, {
  env: {
    ...process.env,
    ROOMS_DATA: data,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333',
  },
  stdio: 'inherit',
})
let ended = null
app.on('exit', (code) => (ended = code))
let browser,
  why = ''
for (let i = 0; !browser && i < 40; i++) {
  await wait(500)
  browser = await chromium
    .connectOverCDP('http://127.0.0.1:9333', { timeout: 5000 })
    .catch((e) => void (why = e.message))
}
if (!browser) {
  check('the app can be reached', false, why)
  console.log('     exit code:', ended)
  console.log(
    ps(
      `Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'rooms|webview' } | ForEach-Object { "$($_.ProcessId) <- $($_.ParentProcessId) $($_.Name) $($_.CommandLine)" | ForEach-Object { $_.Substring(0, [math]::Min(300, $_.Length)) } }`,
    ),
  )
  console.log(
    ps(
      `Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=(Get-Date).AddMinutes(-3)} -ErrorAction SilentlyContinue | Where-Object { $_.Message -match 'rooms' } | Select-Object -First 3 | ForEach-Object Message`,
    ),
  )
  photo('app-0-no-answer')
  process.exit()
}
const page = browser.contexts()[0].pages()[0]
page.on('pageerror', (e) => check('no errors on the page', false, e.message))
const phase = (p) => page.waitForSelector(`[data-phase=${p}]`, { state: 'attached', timeout: 30_000 })
await phase('hall')
await wait(1500)
photo('app-1-hall')
check('sees the open windows', (await page.getByRole('region', { name: 'Work' }).locator('li').count()) > 0)
await page.getByLabel(/A note for/).fill('Send the invoice to Meera')
await page.getByRole('button', { name: 'Arrange It' }).click()
await page.getByRole('radio', { name: 'This Light' }).click()
await wait(3000)
await page.keyboard.press('Escape')
await wait(600)
let t = Date.now()
await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
await phase('away')
console.log(`     walking in took ${Date.now() - t} ms`)
await wait(1500)
check('Work is put away', shown() === 0, `(${shown()} of 5 still shown)`)
photo('app-2-game')
const wall = () => ps(`(Get-ItemProperty 'HKCU:\\Control Panel\\Desktop').Wallpaper`)
check('Game has its own light on the wall', wall().includes('light-game'), wall())

execFileSync(`${release}/rooms.exe`, { env: { ...process.env, ROOMS_DATA: data } }) // opening it again calls the hallway
await phase('hall')
await wait(1500)
photo('app-3-note')
check(
  'the note is on the door',
  (await page.getByRole('region', { name: 'Work' }).textContent()).includes('Meera'),
)
await page.keyboard.press('1')
await phase('away')
await wait(800)
check('Work is back', shown() === 5, `(${shown()} of 5)`)
photo('app-4-work')

execFileSync(`${release}/rooms.exe`, { env: { ...process.env, ROOMS_DATA: data } })
await phase('hall')
await page.keyboard.press('2')
await phase('away')
await wait(500)
check('put away again', shown() === 0)
execFileSync('taskkill', ['/F', '/PID', String(app.pid)])
await wait(3000)
check('killing Rooms brings every window back', shown() === 5, `(${shown()} of 5)`)
check('and the user’s own wallpaper', !wall().includes('light-'), wall())
check(
  'and nothing is left written down',
  JSON.parse(readFileSync(join(data, 'rooms.json'), 'utf8')).hidden.length === 0,
)

// Memory, measured without the test's debugger attached, because that keeps the page awake.
await wait(1500)
const calm = spawn(`${release}/rooms.exe`, { env: { ...process.env, ROOMS_DATA: data }, stdio: 'inherit' })
const memory = () =>
  JSON.parse(
    ps(`$all=Get-CimInstance Win32_Process; $ids=@(${calm.pid}); do { $n=$ids.Count; $ids=@($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId) } while ($ids.Count -ne $n)
$use=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $use[[int]$_.IDProcess]=$_.WorkingSetPrivate }
$rust=0; $web=0; foreach ($p in $all | Where-Object { $ids -contains $_.ProcessId }) { if ($p.Name -eq 'rooms.exe') { $rust+=$use[[int]$p.ProcessId] } else { $web+=$use[[int]$p.ProcessId] } }
@{ rust=[math]::Round($rust/1MB,1); web=[math]::Round($web/1MB,1) } | ConvertTo-Json -Compress`),
  )
await wait(9000)
const awake = memory()
photo('app-5-memory')
ps(`Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.SendKeys]::SendWait('{ESC}')`)
await wait(12000)
const asleep = memory()
console.log(`     memory in the hallway: ${awake.rust} MB Rust, ${awake.web} MB page`)
console.log(`     memory in a room:      ${asleep.rust} MB Rust, ${asleep.web} MB page`)
check('sleeps while you are in a room', asleep.web < awake.web * 0.6)
execFileSync(`${release}/rooms.exe`, { env: { ...process.env, ROOMS_DATA: data } })
await wait(4000)
photo('app-6-awake-again')
check('wakes up again', memory().web > asleep.web)
execFileSync('taskkill', ['/F', '/IM', 'rooms.exe'])
panes.kill()
process.exit()
