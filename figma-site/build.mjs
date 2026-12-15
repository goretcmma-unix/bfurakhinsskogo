// Non-invasive import harness for the real landing page.
//
// Reads user's real built site from ../public-site/index.html, and writes
// index.html here with two additions:
//   1) <base href="/public-site/"> so every relative asset resolves to the
//      untouched public-site folder (serve the REPOSITORY ROOT on :8080).
//   2) a small CSS block that finishes entrance animations instantly and
//      disables smooth scrolling, so html.to.design captures the final state.
//
// public-site/index.html is never modified.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = resolve(here, '..', 'public-site', 'index.html')
const target = resolve(here, 'index.html')

const html = readFileSync(source, 'utf8')

if (!html.includes('<head>')) throw new Error('No <head> in source HTML')
if (!html.includes('</head>')) throw new Error('No </head> in source HTML')

const baseTag = '<base href="/public-site/">'

const overrides = `
<style id="figma-site-overrides">
  /* Import-only overrides. The real public-site/index.html is untouched. */
  html, body { scroll-behavior: auto !important; }
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
  }
  /* The real build blocks text selection as anti-copy. Importers can treat
     non-selectable text as a graphic, so re-enable selection in the copy. */
  html, body, body * {
    -webkit-user-select: text !important;
    user-select: text !important;
    -webkit-touch-callout: default !important;
  }
</style>
`

let out = html.replace('<head>', '<head>' + baseTag)
out = out.replace('</head>', overrides + '</head>')
// Drop the anti-copy context-menu blocker in the import copy.
out = out.replace('<body oncontextmenu="return false">', '<body>')

if (out === html) throw new Error('Nothing injected — check source markers')

writeFileSync(target, out, 'utf8')
console.log(`figma-site/index.html written: ${out.length} chars`)
console.log(`  source: ${source}`)
