/** While a new key is being chosen, pressing an old one shouldn't walk anywhere. */
export const choosing = { key: false }

type Press = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'>
/**
 * The name of a key press, such as "Ctrl+Alt+H". Null unless it is one Rooms can use: Ctrl or Alt, perhaps with Shift,
 * and then a letter, a number or F1 to F12. Named by where the key is, so it works in every keyboard language.
 */
export function chord(e: Press): string | null {
  const key = /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-2])))$/.exec(e.code)
  if (!key || !(e.ctrlKey || e.altKey)) return null
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key[1] ?? key[2] ?? key[3]]
    .filter(Boolean)
    .join('+')
}

/** "2 h 10 min", once there is at least a minute to speak of. */
export function spent(seconds: number): string {
  const minutes = Math.floor(seconds / 60),
    h = Math.floor(minutes / 60),
    m = minutes % 60
  return !minutes ? '' : h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}
