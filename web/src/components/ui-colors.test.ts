import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')

function luminance(hex: string): number {
  const channels = hex.match(/[a-f\d]{2}/gi)!.map((channel) => {
    const value = Number.parseInt(channel, 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
}

for (const theme of [':root', '.dark']) {
  test(`${theme}: las acciones y el texto de acento conservan contraste AA`, () => {
    const block = css.slice(css.indexOf(`${theme} {`)).split('}')[0]!
    const color = (name: string) => {
      const hex = block.match(new RegExp(`--${name}:\\s*(#[a-f\\d]{6})`, 'i'))?.[1]
      expect(hex).toBeDefined()
      return luminance(hex!)
    }
    for (const [foreground, background] of [['on-accent', 'accent'], ['accent-text', 'surface']]) {
      const a = color(foreground!)
      const b = color(background!)
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })
}
