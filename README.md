<div align="center">

# Rooms

### Leave a room and come back to it exactly as it was.

Separate rooms on one Windows PC. Walk out of **Work**, into **Game**, and back again.<br>
Every window is right where you left it.

**[Download](https://github.com/Sanjays2402/Rooms/releases)** &nbsp;·&nbsp; [How it works](#how-it-works) &nbsp;·&nbsp; [What's new](CHANGELOG.md)

![Walking from Work into Game](docs/walk.webp)

</div>

## Why

Your work and your games share one screen. To relax, you close or minimise everything. To get back to work, you find it all again and try to remember where you were.

Rooms gives each part of your day a place of its own. When you leave **Work**, everything stays as you left it, behind a door. When you walk back in, it's all still there.

## How it works

**1. Step into the hallway.** Press **Ctrl + Alt + R**. The room you're in stands open. The other one glows under its door.

![The hallway, with Work open and Game behind its door](docs/hallway.jpg)

**2. Leave yourself a note.** Write what you were doing. It will be on the door when you come back.

**3. Walk through the other door.** The windows you were using are put away, and the other room's windows are back in their places. Apps in the room you left go quiet.

**Need something with you?** Click an app under your door before you go, and its window comes along.

## Find any window

Step into the hallway and start typing. Rooms finds the window whichever room it's in, and **Enter** takes you to it.

![Finding a window by typing](docs/find.jpg)

You can also move a window to another room from here, without leaving the one you're in. Or click an app under any door to go straight to it.

## Let games open the door

Switch on **When a game starts** for your Game room. Start a game and your work is put away behind it. Close the game and you walk back to where you were.

It knows games from Steam, Epic, Xbox, GOG, Riot, EA and Ubisoft, and you can add other apps yourself.

## Add more rooms

Start with Work and Game. Add up to two more, such as Movie or Study.

![Four rooms, with a mail window about to come along](docs/four-rooms.jpg)

## Make each room yours

Give a room its own light, wallpaper, light or dark mode, volume, speakers or headset, and the apps, files, folders and links that open when you walk in. It can also keep the screen on, for films or games with a controller.

![Choosing a light for the Game room](docs/arrange.jpg)

By day, the hallway is bright. It follows the light or dark setting in Windows.

![The hallway by day](docs/day.jpg)

## Keys

| | |
|---|---|
| **Ctrl + Alt + R** | Step into the hallway |
| **Ctrl + Alt + 1** to **4** | Go straight to that room, left to right |
| **Ctrl + Alt + 0** | Go back to the room you were in before |
| **Ctrl + Alt + Shift + 1** to **4** | Send the window in front to that room |
| **Any letter** | Find a window, once you're in the hallway |
| **Esc** | Go back to where you were |

You can move a door along the hallway in **Arrange It**, and its key moves with it. Don't like a key? Open **Settings**, press the one you want to change, and press your own.

## See where the day went

Each door shows how long you've been in that room today. It stops counting when you step away, and you can switch it off. **Settings** shows your whole week.

## Back up, or move to another computer

In **Settings**, save a copy of your rooms, notes and settings to a file. Restore it later, or on another PC. Only restore a file you saved yourself, because rooms can open apps.

## From a Shortcut or Script

Rooms understands three flags. They work whether Rooms is already running or not, so a Stream Deck button, a desktop shortcut or Task Scheduler can drive it.

| | |
|---|---|
| `--hall` | Step into the hallway |
| `--room Game` | Go straight to that room, by its name or its id |
| `--back` | Bring every window back |

```powershell
Rooms.exe --hall
Rooms.exe --room Game
Rooms.exe --back
```

## Good to know

- **Nothing is ever closed.** Rooms only hides windows. If it stops unexpectedly, it's built to bring them all back.
- **It gets out of the way while you play or work.** The hallway closes completely once you're in a room, and opens again when you ask.
- **Everything stays on your computer.** There's no account, and nothing is sent anywhere.
- **Music or chat can stay with you.** Choose apps that are in every room.
- **Some windows can't be put away,** such as apps running as administrator. Rooms tells you which ones stayed.
- **After a restart,** a room's apps open again, and so do your File Explorer folders. Other apps may not open at the same page. Apps from the Microsoft Store don't reopen.
- **It works on Windows,** and it's an early version.

The pictures show made-up windows. Want to build it or change it? See [Working on Rooms](docs/DEVELOPMENT.md).
