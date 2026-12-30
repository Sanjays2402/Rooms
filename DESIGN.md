# Design

**The idea:** changing what you're doing should feel like walking into another room. So there is no app window. You step back from your desk into a hallway, and every room is a doorway full of its own light. The reference is James Turrell's light rooms: plain architecture, and colour that seems to have no surface.

## Rules

- **The light is the design.** It is the one big moment. Everything else stays quiet: one typeface, two greys, no cards, no gradients in the interface, no glow effects in CSS.
- **Light is computed, never painted.** `src/scene/shader.ts` adds up what each point on the floor can see of each doorway. Shadows, reflections and the glow under a shut door all follow from the angle of the doors. Don't fake them with CSS.
- **Words sit on the architecture.** Names, notes and buttons are placed with `project()` from metres on the wall, so they always line up with the doors.
- **Nothing moves unless you do.** The scene draws only when something changes. No loops.
- **Day and night are separate designs.** By day the hall is white plaster and the light only tints it. It follows the Windows theme.

## What it is built from

| | |
|---|---|
| Primitives | Base UI (dialog, menu, select, slider, switch, radio, tooltip), for focus and keyboard behaviour |
| Style | Tailwind CSS v4. Every token is at the top of `src/styles.css` |
| Motion | Motion. Interface: 150 to 300 ms, ease-out. The walk: 720 ms, the only long one |
| Icons | Lucide, 1.5 to 2 px strokes. App icons come from the apps |
| Type | Instrument Sans for everything. Shantell Sans only for handwriting on paper |

shadcn/ui was left out on purpose. Its value is a finished look, and this look had to be drawn from nothing. Base UI is the layer beneath it.

## Words

Rooms, doors, notes, "put away", "bring back". Never "workspace", "profile", "session" or "context". Say what happened to the user's windows, and never let one stay hidden without saying so.
