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
Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, System.IntPtr e); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);'`)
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

/**
 * Waits until the hallway is really on screen, then for its walk to finish. A first start can take far longer than any
 * fixed wait on a computer with no graphics card, and keys typed too early go nowhere.
 */
async function hallway() {
  let up = false
  for (let i = 0; i < 120 && !up; i++) {
    up = (await ps(`[U.W]::IsWindowVisible([U.W]::FindWindow([NullString]::Value, 'Rooms'))`)) === 'True'
    if (!up) await wait(250)
  }
  if (!up) check('the hallway appears', false)
  await wait(4000)
}
/** The room and the windows are checked together, so neither can pass before the walk has happened. */
async function arrives(room, count) {
  for (let i = 0; i < 60; i++) {
    if (book().current === room && (await shown()) === count) return true
    await wait(250)
  }
  return false
}
const where = async () => `(${book().current}, ${await shown()} of 5 shown)`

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
      {
        id: 'game',
        name: 'Game',
        light: 'ember',
        wall: 'picture',
        picture: paper,
        games: true,
        look: 'dark',
      },
    ],
    // A key of the user's own for the hall.
    settings: { keys: ['Ctrl+Alt+H'] },
  }),
)
const ownWall = await wall()
// Starts in light mode, and Game is dark.
const personal = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
await ps(
  `if (!(Test-Path '${personal}')) { New-Item '${personal}' -Force | Out-Null }; 'AppsUseLightTheme','SystemUsesLightTheme' | ForEach-Object { Set-ItemProperty '${personal}' $_ 1 -Type DWord }`,
)
const mode = () =>
  ps(`$p=Get-ItemProperty '${personal}'; "$($p.AppsUseLightTheme)$($p.SystemUsesLightTheme)"`)
async function modeIs(wanted) {
  for (let i = 0; i < 40 && (await mode()) !== wanted; i++) await wait(250)
  return (await mode()) === wanted
}
const start = (stderr = 'inherit') =>
  spawn(`${release}/rooms.exe`, { env, stdio: ['ignore', 'inherit', stderr] })
/** A call made while the hallway is still fading out is ignored, so it has to be gone before it is called again. */
async function gone() {
  for (let i = 0; i < 120; i++) {
    if ((await ps(`[U.W]::IsWindowVisible([U.W]::FindWindow([NullString]::Value, 'Rooms'))`)) !== 'True') {
      return await wait(1000)
    }
    await wait(250)
  }
  check('the hallway goes away', false)
}
// Opening Rooms a second time calls the hallway.
async function again() {
  await gone()
  execFileSync(`${release}/rooms.exe`, { env })
}

const app = start()
await hallway()
await photo('app-1-hall')
if (process.exitCode) {
  // Nothing after this means anything without a hallway, and every step would wait its longest.
  console.log('FAIL stopping here')
  execFileSync('taskkill', ['/F', '/PID', String(app.pid)])
  panes.kill()
  shell.kill()
  process.exit()
}
await click(0.08, 0.48)
await type('Send the invoice')
await wait(500)
await photo('app-2-note')
await click(0.74, 0.55) // the Game door
check('Work is put away', await arrives('game', 0), await where())
await wait(2500)
await photo('app-3-game')
check('the note was kept', book().rooms[0].note === 'Send the invoice', JSON.stringify(book().rooms[0].note))
check('Game has its own wallpaper', (await wall()) === paper, await wall())
check('and its own dark mode', await modeIs('00'), await mode())

await again()
await hallway()
await photo('app-4-note-on-door')
await type('1')
check('Work is back', await arrives('work', 5), await where())
await wait(2500)
await photo('app-5-work')
check(
  'with the user’s own wallpaper',
  !(await wall()).includes('game-paper'),
  `${await wall()} (was ${ownWall})`,
)

await again()
await hallway()
await type('2')
// Killed the moment its wallpaper goes up, which is the worst moment: the user's own must already be written down.
for (let i = 0; i < 100 && (await wall()) !== paper; i++) await wait(50)
check('Game’s wallpaper goes up again', (await wall()) === paper, await wall())
execFileSync('taskkill', ['/F', '/PID', String(app.pid)])
check('killing Rooms brings every window back', await settles(5), `(${await shown()} of 5)`)
/** Waits for the user's own wallpaper to be both on screen and no longer written down as borrowed. */
async function ownWallpaperIsBack() {
  let now = ''
  for (let i = 0; i < 60; i++) {
    now = await wall()
    if (book().own_wall === null && !now.includes('game-paper')) return [true, now]
    await wait(250)
  }
  return [false, `${now} (written down: ${book().own_wall})`]
}
check('and the user’s own wallpaper', ...(await ownWallpaperIsBack()))
check('and the user’s own light mode', await modeIs('11'), await mode())
check('and nothing is left written down', book().hidden.length === 0)

// A timing fault can pass once by luck, so the same worst moment is tried a few more times.
for (let round = 1; round <= 3; round++) {
  writeFileSync(join(data, 'rooms.json'), JSON.stringify({ ...book(), current: 'work' }))
  const victim = start()
  await hallway()
  await type('2')
  for (let i = 0; i < 100 && (await wall()) !== paper; i++) await wait(50)
  execFileSync('taskkill', ['/F', '/PID', String(victim.pid)])
  const back = await settles(5)
  const [own, seen] = await ownWallpaperIsBack()
  check(`killed mid-change again (${round} of 3), all comes back`, back && own && (await modeIs('11')), seen)
}

// Closing in a room, and opening again. Start in Work, where the windows are now on screen.
writeFileSync(join(data, 'rooms.json'), JSON.stringify({ ...book(), current: 'work' }))
const calm = start('pipe')
let said = ''
calm.stderr.on('data', (d) => (said += d))
await hallway()
/** Private memory of Rooms and everything it started, by kind of process. */
const memory = async () =>
  JSON.parse(
    await ps(`$all=Get-CimInstance Win32_Process; $ids=@(${calm.pid}); do { $n=$ids.Count; $ids=@($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId) } while ($ids.Count -ne $n)
$use=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $use[[int]$_.IDProcess]=$_.WorkingSetPrivate }
$by=@{}; foreach ($p in ($all | Where-Object { $ids -contains $_.ProcessId })) { $kind = if ($p.Name -eq 'rooms.exe') { 'rust' } elseif ($p.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'browser' }; $by[$kind] = [math]::Round(($by[$kind] + $use[[int]$p.ProcessId]/1MB), 1) }
$by | ConvertTo-Json -Compress`),
  )
const awake = await memory()
await type('{ESC}')
await wait(12_000)
const away = await memory()
const total = (m) => Math.round(Object.values(m).reduce((a, b) => a + b, 0) * 10) / 10
console.log(`     memory in the hallway: ${total(awake)} MB ${JSON.stringify(awake)}`)
console.log(`     memory in a room:      ${total(away)} MB ${JSON.stringify(away)}`)
check(
  'the hallway is closed while you are in a room',
  !away.renderer && !away.browser && !away['gpu-process'],
  JSON.stringify(away),
)
check('and Rooms holds far less', total(away) < total(awake) * 0.3, `(${total(awake)} to ${total(away)} MB)`)
await again()
await hallway()
console.log(`     ${said.trim().split('\n').join('\n     ')}`)
await photo('app-6-awake-again')
await type('2')
check('a new hallway opens and works', await arrives('game', 0), await where())

// A game starts, and later ends. Nobody touches Rooms.
await again()
await hallway()
await type('1')
check('back in Work before the game', await arrives('work', 5), await where())
await gone()
const shelf = join(data, 'steamapps', 'common', 'Test Game')
mkdirSync(shelf, { recursive: true })
copyFileSync(`${release}/examples/panes.exe`, join(shelf, 'game.exe'))
const game = spawn(join(shelf, 'game.exe'), ['game'], { stdio: 'ignore' })
check('starting a game opens its door', await arrives('game', 0), await where())
await wait(1000)
await photo('app-7-game-started')
game.kill()
check('closing it walks you back to where you were', await arrives('work', 5), await where())
await wait(2500)
await photo('app-8-back-at-work')
await again()
await hallway()
await type('2')
await arrives('game', 0)
execFileSync('taskkill', ['/F', '/PID', String(calm.pid)])
check('and gives everything back at the end', await settles(5))
if (!existsSync(join(data, 'rooms.json'))) check('the book is still there', false)

// Flags: a cold start can walk straight into a room, and a second copy can move the open one.
// (The section above leaves the book in Game with every window back on screen, so they belong to Game.)
const cli = spawn(`${release}/rooms.exe`, ['--room', 'work'], { env, stdio: 'inherit' })
// It walks straight in, so the hallway may be gone before anyone can look for it.
check('--room work walks straight into Work', await arrives('work', 0), await where())
await gone()
execFileSync(`${release}/rooms.exe`, ['--room', 'game'], { env })
check('--room game from another copy walks to Game', await arrives('game', 5), await where())
await gone()
execFileSync(`${release}/rooms.exe`, ['--room=work'], { env })
check('--room=work works too', await arrives('work', 0), await where())
await gone()
execFileSync(`${release}/rooms.exe`, ['--back'], { env })
check('--back brings every window back', await settles(5))
check('and light mode is back in Work', await modeIs('11'), await mode())
check('and nothing stays written down', await until(() => book().hidden.length === 0))
execFileSync('taskkill', ['/F', '/PID', String(cli.pid)])
// A key the user chose, registered with Windows for real.
const keyed = start()
await hallway() // starting it opens the hallway
await type('{ESC}')
await gone()
await type('^%h')
await hallway()
check(
  'the key of your own opens the hallway',
  (await ps(`[U.W]::IsWindowVisible([U.W]::FindWindow([NullString]::Value, 'Rooms'))`)) === 'True',
)
await photo('app-9-own-key')

// Finds a window in another room by typing its name, and goes to it.
await type('2')
check('back in Game before looking for a window', await arrives('game', 0), await where())
await again()
await hallway()
await type('minimised')
await wait(1000)
await photo('app-10-find')
await type('{ENTER}')
check('finding a window walks to its room', await arrives('work', 5), await where())
const front = () =>
  ps(
    `$s=New-Object Text.StringBuilder 200; [void][U.W]::GetWindowText([U.W]::GetForegroundWindow(),$s,200); $s.ToString()`,
  )
let ahead = ''
for (let i = 0; i < 40 && (ahead = await front()) !== 'Minimised'; i++) await wait(250)
check('and brings that window to the front', ahead === 'Minimised', `(${ahead})`)
await photo('app-11-found')

// Sends the window in front to Game with a key, then goes to the last room and back with another.
await gone()
await type('^%+2')
check('a key sends the window in front to Game', await arrives('work', 4), await where())
await type('^%0')
check('a key goes to the last room, where it waits', await arrives('game', 1), await where())
await gone()
await type('^%0')
check('and the same key comes back', await arrives('work', 4), await where())
check(
  'time is counted for the rooms',
  Object.values(book().spent ?? {}).some((s) => s > 0),
  JSON.stringify(book().spent),
)
execFileSync('taskkill', ['/F', '/PID', String(keyed.pid)])
panes.kill()
shell.kill()
process.exit()
