// Puts the page of the key box together: the list of services and the key reader are the ones Natta uses.
// The server only sends scripts and styles whose fingerprint it was given together with the page.
//   node tools/key-box/build.mjs out.json
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const here = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const plain = (source) => source.replace(/^\/\/.*\n/gm, '').replace(/^export /gm, '')
export function buildPage() {
  const html = here('page.html').replace('/* SERVICES */', () => plain(here('../../src/services.mjs'))).replace('/* KEYS */', () => plain(here('../../src/keys.mjs')))
  const hash = (tag) => `'sha256-${createHash('sha256').update(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(html)[1]).digest('base64')}'`
  return { html, script: hash('script'), style: hash('style') }
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(buildPage()))
