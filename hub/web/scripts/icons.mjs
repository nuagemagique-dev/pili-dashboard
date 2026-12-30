// Writes src/ui/icons.ts: only the Lucide icons the interface uses, as path data.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'

const { icons } = createRequire(import.meta.url)('@iconify-json/lucide/icons.json')
const NAMES = `house shopping-bag utensils chart-column users settings ellipsis table chevron-down
  chevron-right chevron-left ban pause play calendar-off tag check x plus minus search store scroll-text
  circle-x triangle-exclamation-point download phone map-pin clock pencil trash arrow-up arrow-down log-out globe
  sun moon image ticket bell bell-off info lock file-text printer rotate-ccw eye-off`.split(/\s+/u)

const missing = NAMES.filter((name) => !icons[name])
if (missing.length) throw new Error(`Unknown icons: ${missing.join(', ')}`)
const lines = NAMES.sort().map(
  (name) =>
    `  ${JSON.stringify(name)}: ${JSON.stringify(icons[name].body.replace(/ ?(?:fill|stroke|stroke-linecap|stroke-linejoin|stroke-width)="[^"]*"/gu, ''))},`,
)
writeFileSync(
  new URL('../src/ui/icons.ts', import.meta.url),
  `// Made by scripts/icons.mjs from Lucide (ISC licence). Do not edit.\nexport const ICONS = {\n${lines.join('\n')}\n}\n\nexport type IconName = keyof typeof ICONS\n`,
)
