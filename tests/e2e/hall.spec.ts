import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const open = async (page: Page, query = '') => {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.goto('/' + query)
  await expect(page.locator('[data-phase=hall]')).toBeVisible()
}
const phase = (page: Page, p: string) => expect(page.locator(`[data-phase=${p}]`)).toHaveCount(1)
const call = (page: Page, to: string | null) =>
  page.evaluate((t) => void (window as unknown as { call(t: string | null): void }).call(t), to)
const here = (page: Page, name: string) =>
  expect(page.getByRole('region', { name, exact: true })).toContainText('You’re here')

test('walks into a room, and back out into the hall', async ({ page }) => {
  await open(page)
  await here(page, 'Work')
  await expect(page.getByRole('region', { name: 'Game' })).toContainText('2 windows waiting')
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Game')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('4 windows waiting')
})

test('a note is on the door when you come back', async ({ page }) => {
  await open(page)
  await page.getByLabel('A note for when you come back to Work').fill('Finish the invoice')
  await page.keyboard.press('1') // typing a number is not a command
  await expect(page.getByLabel(/A note for/)).toHaveValue('Finish the invoice1')
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('Finish the invoice1')
  await expect(page.getByLabel('A note for when you come back to Game')).toHaveValue('')
})

test('works from the keyboard alone', async ({ page }) => {
  await open(page)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: /^Enter Game, 2/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await page.keyboard.press('1')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Work')
  await page.keyboard.press('Escape')
  await phase(page, 'away')
})

test('a key goes straight to a room, without stopping in the hall', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Escape')
  await phase(page, 'away')
  await call(page, 'game')
  await phase(page, 'walking')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Game')
})

test('says so when something goes wrong, and moves nothing', async ({ page }) => {
  await open(page, '?fail')
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Nothing was moved')
  await here(page, 'Work')
})
test('names a window that had to stay', async ({ page }) => {
  await open(page, '?stuck')
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Task Manager stayed on screen')
  await here(page, 'Game')
})

test('arranges a room', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Arrange It' }).click()
  const panel = page.getByRole('dialog', { name: /^Arrange/ }) // its name follows the room’s
  await panel.getByRole('radio', { name: 'Reef' }).click()
  await panel.getByRole('textbox', { name: 'Name' }).fill('Play')
  await panel.getByRole('switch', { name: 'When a game starts' }).click()
  await panel.getByRole('button', { name: 'Add an App' }).first().click()
  await expect(panel).toContainText('Spotify')
  await panel.getByRole('button', { name: 'Remove Spotify' }).click()
  await expect(panel).not.toContainText('Spotify')
  await panel.getByRole('combobox', { name: 'Sound comes from' }).click()
  await page.getByRole('option', { name: 'Headset' }).click()
  await panel.getByRole('switch', { name: 'Set the volume' }).click()
  await expect(panel.getByRole('slider')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await phase(page, 'hall') // Escape closed the panel, not the hallway
  await expect(page.getByRole('heading', { name: 'Play' })).toBeVisible()
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await expect(page.getByRole('radio', { name: 'Reef' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'When a game starts' })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Sound comes from' })).toContainText('Headset')
})

test('takes a window along to the next room', async ({ page }) => {
  await open(page)
  const mail = page.getByRole('button', { name: 'Take Mail with you' })
  await mail.click()
  await expect(mail).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('1 window coming with you')
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('3 windows waiting')
  await expect(page.getByRole('button', { name: 'Take Mail with you' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})

const focused = (page: Page) => page.evaluate(() => (window as unknown as { focused: string }).focused)

test('finds a window by typing, and walks to it', async ({ page }) => {
  await open(page)
  await page.keyboard.type('friends') // at once: no letter may be lost while the box opens
  const find = page.getByRole('dialog', { name: 'Find a Window' })
  await expect(find.getByRole('textbox')).toHaveValue('friends')
  await expect(find.getByRole('listitem')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await phase(page, 'away')
  expect(await focused(page)).toBe('6')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Game')
  await page.keyboard.press('Control+f')
  await find.getByRole('textbox').fill('zzz')
  await expect(find).toContainText('No window has that name.')
  await page.keyboard.press('Enter') // nothing to go to
  await page.keyboard.press('Escape')
  await expect(find).toHaveCount(0)
  await phase(page, 'hall') // Escape closed the box, not the hallway
})

test('goes through the windows with the arrow keys', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Find a Window' }).click()
  const find = page.getByRole('dialog', { name: 'Find a Window' })
  await expect(find.getByRole('listitem')).toHaveCount(6)
  await page.keyboard.press('ArrowDown')
  await expect(find.getByRole('button', { name: /^Invoices/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(find.getByRole('textbox')).toBeFocused()
})

test('moves windows between rooms without leaving', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Find a Window' }).click()
  const find = page.getByRole('dialog', { name: 'Find a Window' })
  await find.getByRole('button', { name: 'Move Library to another room' }).click()
  await page.getByRole('menuitem', { name: 'Bring Here' }).click()
  await expect(find.getByRole('status')).toHaveText('Library is here now.')
  await find.getByRole('button', { name: 'Move Inbox to another room' }).click()
  await page.getByRole('menuitem', { name: 'Move to Game' }).click()
  await expect(find.getByRole('status')).toHaveText('Inbox is in Game now.')
  await page.keyboard.press('Escape')
  await here(page, 'Work')
  await expect(page.getByRole('button', { name: 'Take Library with you' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Go to Mail in Game' })).toBeVisible()
})

test('goes straight to an app behind another door', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Go to Chat in Game' }).click()
  await phase(page, 'away')
  expect(await focused(page)).toBe('6')
})

test('shows every window when there are too many for the floor', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  await open(page, '?many&more=2')
  const box = async (name: string) => (await page.getByRole('list', { name }).boundingBox())!
  const [work, game] = [await box('Apps in Work'), await box('Apps in Game')]
  expect(work.x + work.width).toBeLessThanOrEqual(game.x)
  await page.getByRole('button', { name: /show every window in Work/ }).click()
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(9)
})

test('names stay level when only some rooms have a time', async ({ page }) => {
  await open(page, '?time&more=2')
  const tops = await page
    .locator('main h2')
    .evaluateAll((all) => all.map((h) => Math.round(h.getBoundingClientRect().top)))
  expect(new Set(tops).size).toBe(1)
})

test('adds a room with a name of your own from the keyboard', async ({ page }) => {
  await open(page)
  const settings = page.getByRole('button', { name: 'Settings' })
  const panel = page.getByRole('dialog', { name: 'The Hallway' })
  const name = panel.getByRole('textbox', { name: 'New room name' })
  const add = panel.getByRole('button', { name: 'Add Room', exact: true })
  await settings.press('Enter')
  await panel.getByRole('button', { name: 'Quiet' }).press('Tab')
  await expect(name).toBeFocused()
  await expect(add).toBeDisabled()
  await page.keyboard.type('   ')
  await page.keyboard.press('Enter')
  await expect(add).toBeDisabled()
  await page.keyboard.type('Studio 2  ')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Studio 2', exact: true })).toBeVisible()

  await settings.click()
  await expect(name).toHaveValue('')
  const long = 'A room for making things'
  await name.fill(long + ' today')
  await expect(name).toHaveValue(long)
  await add.click()
  await expect(page.getByRole('heading', { name: long, exact: true })).toBeVisible()
  await settings.click()
  await expect(panel).toContainText('The hallway is full')
  await expect(name).toHaveCount(0)
})

test('adds rooms until the hallway is full, and removes one', async ({ page }) => {
  await open(page)
  for (const name of ['Movie', 'Study']) {
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('dialog').getByRole('button', { name }).click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog')).toContainText('The hallway is full')
  await page.keyboard.press('Escape')
  await page.keyboard.press('4')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Study')
  await page.getByRole('button', { name: /^Enter Work, 4/ }).focus()
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await page.getByRole('button', { name: 'Remove…' }).click()
  await page.getByRole('button', { name: 'Remove Work' }).click()
  await expect(page.getByRole('region', { name: 'Work' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Take Mail with you' })).toBeVisible() // its windows came here
})

test('moves a door along the hallway, and its key follows it', async ({ page }) => {
  await open(page)
  // The panel opens on the room next door, Game, which stands on the right.
  await page.getByRole('button', { name: 'Arrange It' }).click()
  const panel = page.getByRole('dialog', { name: 'Arrange Game' })
  await expect(panel.getByRole('button', { name: 'Move Left' })).toBeEnabled()
  await expect(panel.getByRole('button', { name: 'Move Right' })).toBeDisabled()
  await panel.getByRole('button', { name: 'Move Left' }).click()
  await expect(panel.getByRole('button', { name: 'Move Left' })).toBeDisabled()
  await expect(panel.getByRole('button', { name: 'Move Right' })).toBeEnabled()
  await panel.getByRole('button', { name: 'Move Right' }).click()
  await expect(panel.getByRole('button', { name: 'Move Right' })).toBeDisabled()
  await panel.getByRole('button', { name: 'Move Left' }).click()
  await expect(panel.getByRole('button', { name: 'Move Left' })).toBeDisabled()
  // The panel still arranges the same room, now on the left.
  await expect(panel).toContainText('Arrange Game')
  await page.keyboard.press('Escape')
  await expect(page.locator('main section').first()).toHaveAttribute('aria-label', 'Game')
  // Key 1 belongs to the first door, which is Game now.
  await page.keyboard.press('1')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Game')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('4 windows waiting')
})

test('shows the time spent in each room, and can stop', async ({ page }) => {
  await open(page, '?time')
  await expect(page.getByRole('region', { name: 'Work' })).toContainText('2 h 11 min today')
  await expect(page.getByRole('region', { name: 'Game' })).toContainText('42 min today')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Show time in each room' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Work' })).not.toContainText('today')
})

test('shows the week, one row for each room', async ({ page }) => {
  await open(page, '?time')
  await page.getByRole('button', { name: 'Settings' }).click()
  const week = page.getByRole('table', { name: /last seven days/ })
  await expect(week.getByRole('row', { name: /^Work/ })).toContainText('28 h 26 min')
  // The name has room, and the total stays on one line.
  expect((await week.getByRole('rowheader', { name: /^Work/ }).boundingBox())!.width).toBeGreaterThan(110)
  await expect(week.getByRole('row', { name: /^Game/ }).getByRole('cell').last()).toHaveText('42 min')
  await week.getByRole('row', { name: /^Game/ }).getByRole('cell').last().hover()
  await expect(page.getByText('Game, today')).toBeVisible()
  await page.getByRole('switch', { name: 'Show time in each room' }).click()
  await expect(week).toHaveCount(0)
})

test('gives a room its own light or dark mode, and keeps the screen on', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await page.getByRole('radio', { name: 'Dark Mode' }).click()
  await page.getByRole('switch', { name: 'Keep the screen on' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await expect(page.getByRole('radio', { name: 'Dark Mode' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Keep the screen on' })).toBeChecked()
})

test('a private room shows nothing until you walk in', async ({ page }) => {
  await open(page, '?note=Buy%20a%20ring')
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await page.getByRole('switch', { name: 'Keep this room private' }).click()
  await page.keyboard.press('Escape')
  const game = page.getByRole('region', { name: 'Game' })
  await expect(game).toContainText('2 windows inside')
  await expect(game).toContainText('Private')
  await expect(game).not.toContainText('Buy a ring')
  await expect(page.getByRole('button', { name: /in Game$/ })).toHaveCount(0)
  await page.keyboard.type('friends')
  await expect(page.getByRole('dialog')).toContainText('No window has that name.')
  await page.keyboard.press('Escape')
  // Changing the room from outside keeps the note that isn't shown.
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await page.getByRole('radio', { name: 'Reef' }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('2')
  await phase(page, 'away')
  await call(page, null)
  await phase(page, 'hall')
  await here(page, 'Game')
  await expect(page.getByLabel(/A note for/)).toHaveValue('Buy a ring')
  await expect(page.getByRole('button', { name: 'Take Library with you' })).toBeVisible()
})

test('gives a room its own microphone and a steady aim', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await page.getByRole('switch', { name: 'Steady aim' }).click()
  await page.getByRole('combobox', { name: 'Microphone' }).click()
  await page.getByRole('option', { name: 'Webcam' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Arrange It' }).click()
  await expect(page.getByRole('switch', { name: 'Steady aim' })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Microphone' })).toContainText('Webcam')
})

test('opens files, folders and links with a room', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Arrange It' }).click()
  const panel = page.getByRole('dialog', { name: 'Arrange Game' })
  await panel.getByRole('button', { name: 'Add a File' }).click()
  await panel.getByRole('button', { name: 'Add a Folder' }).click()
  await panel.getByRole('button', { name: 'Add a Link' }).click()
  await page.keyboard.type('not a link')
  await page.keyboard.press('Enter')
  await expect(panel).toContainText('doesn’t look like a web address')
  await panel.getByRole('textbox', { name: 'Web address' }).fill('www.example.com/guide')
  await page.keyboard.press('Enter')
  for (const name of ['Lease.pdf', 'Papers', 'example.com/guide'])
    await expect(panel.getByRole('button', { name: `Remove ${name}`, exact: true })).toBeVisible()
  await expect(panel.getByRole('textbox', { name: 'Web address' })).toHaveCount(0)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})

test('has a key for the last room', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(
    page.getByRole('button', { name: /^Ctrl ?Alt ?0 ?, change the key for: Back to the last room/ }),
  ).toBeVisible()
})

test('changes a key, refuses a bad one, and puts it back', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'The Hallway' })
  await panel.getByRole('button', { name: /change the key for: Step into the hall/ }).click()
  await page.keyboard.press('h')
  await expect(panel).toContainText('Hold Ctrl or Alt')
  await page.keyboard.press('Control+Alt+1')
  await expect(panel).toContainText('Rooms already uses that one')
  await page.keyboard.press('Control+Alt+h')
  await expect(
    panel.getByRole('button', { name: /^Ctrl ?Alt ?H ?, change the key for: Step into the hall/ }),
  ).toBeVisible()
  await panel.getByRole('button', { name: /change the key for: Go straight to Work/ }).click()
  await page.keyboard.press('Escape') // ends the choosing only
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Reset the key for: Step into the hall' }).click()
  await expect(
    panel.getByRole('button', { name: /^Ctrl ?Alt ?R ?, change the key for: Step into the hall/ }),
  ).toBeVisible()
  await phase(page, 'hall')
})

test('saves a copy, and asks before restoring one', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'The Hallway' })
  await panel.getByRole('button', { name: 'Save a Copy…' }).click()
  await expect(panel).toContainText('Saved.')
  await panel.getByRole('button', { name: 'Restore from a Copy…' }).click()
  await expect(panel).toContainText('only restore a file you saved')
  await panel.getByRole('button', { name: 'Choose a File and Replace' }).click()
  await expect(panel).toContainText('Restored.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Restored' })).toBeVisible()
})

test('brings everything back, and asks before quitting', async ({ page }) => {
  await open(page, '?taken')
  await page.getByRole('button', { name: 'Settings' }).click()
  const panel = page.getByRole('dialog', { name: 'The Hallway' })
  await expect(panel).toContainText('Another app uses these keys')
  await panel.getByRole('button', { name: 'Bring Them All Here' }).click()
  await expect(panel).toContainText('No windows are hidden right now.')
  await panel.getByRole('button', { name: 'Quit Rooms' }).click()
  await expect(panel.getByRole('button', { name: 'Quit and Show All Windows' })).toBeVisible()
})

test('fades instead of walking when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.getByRole('button', { name: 'Enter Game', exact: true }).click()
  await phase(page, 'away')
})

for (const [width, height, more] of [
  [1024, 768, 0],
  [1280, 1024, 1],
  [1280, 800, 2],
  [3440, 1440, 2],
])
  test(`${more + 2} rooms fit at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, `?more=${more}`)
    const paper = page.getByLabel(/A note for/)
    for (const x of [
      paper,
      page.getByRole('button', { name: 'Settings' }),
      page.getByRole('heading', { name: 'Game' }),
    ])
      await expect(x).toBeInViewport({ ratio: 1 })
    const note = (await paper.boundingBox())!,
      door = (await page.locator('[data-door="0"]').boundingBox())!
    expect(note.x).toBeGreaterThan(8)
    expect(note.x + note.width).toBeLessThan(door.x)
  })

test('long names and notes stay inside their place', async ({ page }) => {
  const long = 'Averyveryverylongroomname'
  await open(page, `?name=${long}&note=${'Antidisestablishmentarianism '.repeat(8)}`)
  const door = (await page.locator('[data-door="1"]').boundingBox())!
  const paper = (await page.getByText(/^Antidis/).boundingBox())!
  expect(paper.x).toBeGreaterThan(door.x)
  expect(paper.x + paper.width).toBeLessThan(door.x + door.width)
  expect(paper.y + paper.height).toBeLessThan(door.y + door.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280)
})

for (const colorScheme of ['dark', 'light'] as const)
  test(`has no accessibility problems, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await open(page, '?note=Hello&more=1&time')
    const check = async (where: string, skip: string[] = []) => {
      await page.waitForTimeout(300)
      const { violations } = await new AxeBuilder({ page }).disableRules(skip).analyze()
      expect(violations.map((v) => `${where}: ${v.id} ${v.nodes[0].target}`)).toEqual([])
    }
    await check('hall')
    await page.getByRole('button', { name: 'Arrange It' }).click()
    await check('room')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Settings' }).click()
    await check('settings')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Find a Window' }).click()
    await check('find')
    await page.getByRole('button', { name: 'Move Library to another room' }).click()
    await check('move menu', ['region']) // an open menu stands outside the page's landmarks
  })
