/** The last seven days by this computer's clock, oldest first, named as 2026-12-29. */
export const lastDays = (now = new Date()): string[] =>
  Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i)
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  })
