/**
 * Serialises the question bank the way the committed file is written: two-space JSON with arrays of short
 * strings kept on one line (aliases, tags, fixtures). Approving a question then changes only its own lines, and
 * test/review.test.ts proves this reproduces the committed file byte for byte.
 */
const WIDTH = 100

export function formatBank(bank: unknown): string {
  const text = JSON.stringify(bank, null, 2)
  const collapsed = text.replace(
    /^([ \t]*)(.*)\[\n((?:[ \t]+"(?:[^"\\\n]|\\.)*",?\n)+)[ \t]*\](,?)$/gm,
    (whole, indent: string, before: string, items: string, comma: string) => {
      const inline = items
        .trim()
        .split('\n')
        .map((l) => l.trim())
        .join(' ')
      const line = `${indent}${before}[${inline}]${comma}`
      return line.length <= WIDTH ? line : whole
    },
  )
  return `${collapsed}\n`
}
