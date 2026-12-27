// Uses the real app the way a person does, with the mouse and keyboard, over real windows. It takes over the screen,
// so it only runs in CI.
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if (!process.env.CI) throw new Error('This moves every window on the screen, so it only runs in CI.')
mkdirSync('shots', { recursive: true })
const release = 'src-tauri/target/release',
  data = mkdtempSync(join(tmpdir(), 'rooms-')),
  env = { ...process.env, ROOMS_DATA: data },
  wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const check = (what, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${detail}`)
  if (!ok) process.exitCode = 1
}
const until = async (done, seconds = 15) => {
  for (let i = 0; i < seconds * 4 && !done(); i++) await wait(250)
  return done()
}

// One PowerShell stays open, because starting one for every question takes a second each.
const shell = spawn('powershell', ['-NoProfile', '-Command', '-'], { stdio: ['pipe', 'pipe', 'inherit'] })
let heard = ''
shell.stdout.on('data', (d) => (heard += d))
let asked = 0
async function ps(script) {
  const end = `<<${++asked}>>`
  shell.stdin.write(`& { ${script.replace(/\r?\n/g, '; ')} }; '${end}'\n\n`)
  while (!heard.includes(end)) await wait(20)
  const answer = heard.slice(0, heard.indexOf(end)).trim()
  heard = heard.slice(heard.indexOf(end) + end.length)
  return answer
}
await ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, System.IntPtr e);'`)
const photo = (name) =>
  ps(`$b=[Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object Drawing.Bitmap $b.Width,$b.Height
[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size)
$i.Save('${resolve('shots', name + '.png')}')`)
const type = (keys) => ps(`[Windows.Forms.SendKeys]::SendWait('${keys}')`)
/** Clicks at a share of the screen's width and height. */
const click = (x, y) =>
  ps(`$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds
[Windows.Forms.Cursor]::Position = New-Object Drawing.Point ([int]($b.Width*${x})),([int]($b.Height*${y}))
Start-Sleep -Milliseconds 150
[U.W]::mouse_event(2,0,0,0,[IntPtr]::Zero); [U.W]::mouse_event(4,0,0,0,[IntPtr]::Zero)`)
const wall = () => ps(`(Get-ItemProperty 'HKCU:\\Control Panel\\Desktop').Wallpaper`)

const panes = spawn(`${release}/examples/panes.exe`, { stdio: ['ignore', 'pipe', 'inherit'] })
let out = ''
panes.stdout.on('data', (d) => (out += d))
await until(() => out.trim().split('\n').length >= 5)
const handles = out.trim().split(/\s+/)
const shown = async () =>
  +(await ps(`@(${handles.join(',')} | Where-Object { [U.W]::IsWindowVisible([IntPtr][long]$_) }).Count`))
const settles = async (count) => {
  for (let i = 0; i < 24 && (await shown()) !== count; i++) await wait(250)
  return (await shown()) === count
}

// Game has a wallpaper of its own. The app fills in everything else.
const book = () => JSON.parse(readFileSync(join(data, 'rooms.json'), 'utf8'))
const paper = join(data, 'game-paper.png')
copyFileSync('src-tauri/icons/icon.png', paper)
writeFileSync(
  join(data, 'rooms.json'),
  JSON.stringify({
    current: 'work',
    rooms: [
      { id: 'work', name: 'Work', light: 'daybreak' },
      { id: 'game', name: 'Game', light: 'ember', wall: 'picture', picture: paper, games: true },
    ],
  }),
)
const ownWall = await wall()
const start = () => spawn(`${release}/rooms.exe`, { env, stdio: 'inherit' })
const again = () => execFileSync(`${release}/rooms.exe`, { env }) // opening it a second time calls the hallway
const HALL = 5000 // long enough for a computer with no graphics card

const app = start()
await wait(12_000)
await photo('app-1-hall')
await click(0.08, 0.48)
await type('Send the invoice')
await wait(500)
await photo('app-2-note')
await click(0.74, 0.55) // the Game door
check('Work is put away', await settles(0), `(${await shown()} of 5 still shown)`)
await wait(2500)
await photo('app-3-game')
check('the book says Game', book().current === 'game')
check('the note was kept', book().rooms[0].note === 'Send the invoice', JSON.stringify(book().rooms[0].note))
check('Game has its own wallpaper', (await wall()) === paper, await wall())

again()
await wait(HALL)
await photo('app-4-note-on-door')
await type('1')
check('Work is back', await settles(5), `(${await shown()} of 5)`)
await wait(2500)
await photo('app-5-work')
check(
  'with the user’s own wallpaper',
  !(await wall()).includes('game-paper'),
  `${await wall()} (was ${ownWall})`,
)

again()
await wait(HALL)
await type('2')
check('put away again', await settles(0))
await wait(1500)
execFileSync('taskkill', ['/F', '/PID', String(app.pid)])
check('killing Rooms brings every window back', await settles(5), `(${await shown()} of 5)`)
check(
  'and the user’s own wallpaper',
  (await until(() => book().own_wall === null)) && !(await wall()).includes('game-paper'),
  await wall(),
)
check('and nothing is left written down', book().hidden.length === 0)

// Memory, in the hallway and then in a room.
const calm = start()
await wait(10_000)
const memory = async () =>
  JSON.parse(
    await ps(`$all=Get-CimInstance Win32_Process; $ids=@(${calm.pid}); do { $n=$ids.Count; $ids=@($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId) } while ($ids.Count -ne $n)
$use=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $use[[int]$_.IDProcess]=$_.WorkingSetPrivate }
$rust=0; $web=0; foreach ($p in ($all | Where-Object { $ids -contains $_.ProcessId })) { if ($p.Name -eq 'rooms.exe') { $rust+=$use[[int]$p.ProcessId] } else { $web+=$use[[int]$p.ProcessId] } }
@{ rust=[math]::Round($rust/1MB,1); web=[math]::Round($web/1MB,1) } | ConvertTo-Json -Compress`),
  )
const awake = await memory()
await type('{ESC}')
await wait(12_000)
const asleep = await memory()
console.log(`     memory in the hallway: ${awake.rust} MB Rust, ${awake.web} MB page`)
console.log(`     memory in a room:      ${asleep.rust} MB Rust, ${asleep.web} MB page`)
check('sleeps while you are in a room', asleep.web < awake.web * 0.7)
again()
await wait(HALL)
await photo('app-6-awake-again')
await type('2')
check('wakes up and still works', await settles(0))

// A game starts, and later ends. Nobody touches Rooms.
again()
await wait(HALL)
await type('1')
await settles(5)
await wait(3000)
const shelf = join(data, 'steamapps', 'common', 'Test Game')
mkdirSync(shelf, { recursive: true })
copyFileSync(`${release}/examples/panes.exe`, join(shelf, 'game.exe'))
const game = spawn(join(shelf, 'game.exe'), ['game'], { stdio: 'ignore' })
check('starting a game opens its door', (await settles(0)) && book().current === 'game', book().current)
await wait(1000)
await photo('app-7-game-started')
game.kill()
check('closing it walks you back', await settles(5), `(${await shown()} of 5)`)
check('to the room you came from', await until(() => book().current === 'work'), book().current)
await wait(2500)
await photo('app-8-back-at-work')
again()
await wait(HALL)
await type('2')
await settles(0)
execFileSync('taskkill', ['/F', '/PID', String(calm.pid)])
check('and gives everything back at the end', await settles(5))
if (!existsSync(join(data, 'rooms.json'))) check('the book is still there', false)

// Flags: a cold start can walk straight into a room, and a second copy can move the open one.
// (The section above leaves the book in Game with every window back on screen.)
const cli = spawn(`${release}/rooms.exe`, ['--room', 'work'], { env, stdio: 'inherit' })
await wait(12_000)
check(
  '--room work walks straight into Work',
  (await settles(0)) && (await until(() => book().current === 'work')),
  book().current,
)
execFileSync(`${release}/rooms.exe`, ['--room', 'game'], { env })
check(
  '--room game from another copy walks to Game',
  (await settles(0)) && (await until(() => book().current === 'game')),
  book().current,
)
execFileSync(`${release}/rooms.exe`, ['--room=work'], { env })
check(
  '--room=work works too',
  (await settles(0)) && (await until(() => book().current === 'work')),
  book().current,
)
execFileSync(`${release}/rooms.exe`, ['--back'], { env })
check('--back brings every window back', await settles(5))
check('and nothing stays written down', await until(() => book().hidden.length === 0))
execFileSync('taskkill', ['/F', '/PID', String(cli.pid)])
panes.kill()
shell.kill()
process.exit()
