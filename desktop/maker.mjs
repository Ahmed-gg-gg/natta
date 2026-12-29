// Makes one whole file in a single go: a presentation, a document, a table, a page, a small game. Pages and
// games are started once in a hidden window before the person sees them, and what breaks is repaired.
import { hasArabic } from '../src/arabic.mjs'
import { BrainError } from './brain.mjs'
import { nowText } from './region.mjs'

export const KINDS = Object.freeze(['pptx', 'docx', 'xlsx', 'html', 'txt'])
const COMMON = (region, now) => `Today is ${nowText(region, now)}; the person lives in ${region.country}. Write in Arabic unless they want another language. Real, complete and correct content, no placeholders, nothing to be filled in later except personal details you cannot know. Return only the content of the file, without a word before or after it.`
const HOW = {
  pptx: 'You write presentations. Return an outline: "# title" starts a slide, "- point" is a line on it. The first slide is the cover: a title and one short line. Then 7 to 12 slides unless they want another number, each with 3 to 6 points of at most 14 words that say something concrete. End with a conclusion.',
  docx: 'You write documents. Plain text with line breaks, no Markdown signs. A title in the first line. As long as the thing deserves: a letter fits on one page, a report has headings and full paragraphs.',
  xlsx: 'You make spreadsheets. Return comma separated rows; put a text with a comma in double quotes. The first row holds the headings. Numbers without units. Use formulas such as =B2*C2 and =SUM(D2:D9) for everything that is calculated, and give sums at the end when they make sense.',
  html: 'You build one complete, polished page, tool or game in a single HTML file. All CSS and JavaScript are inside; nothing is loaded from anywhere. It works by double click, offline, with mouse, keyboard and touch, in every window size. The interface is Arabic from right to left unless they want another language. Beautiful modern design, clear instructions on the page, a score and a new-game button in games, and it keeps running without errors. Begin with <!doctype html> and end with </html>.',
  txt: 'You write texts. Plain text only.',
}
const unfence = (text) => text.trim().replace(/^```[a-z]*\s*\n/i, '').replace(/\n```\s*$/, '').trim()

export function createMaker({ brain, region, tryPage = null, now = () => new Date() }) {
  async function ask(kind, question, { signal }) {
    const { value } = await brain.ask({
      system: `${HOW[kind]}\n${COMMON(region, now())}`, text: question, plain: true, long: true, maxTokens: 16_000,
      accept(text) {
        const body = unfence(text)
        if (kind === 'html') {
          const from = body.search(/<!doctype html|<html/i)
          const to = body.toLowerCase().lastIndexOf('</html>')
          if (from < 0 || to < from) throw new BrainError('length')
          return body.slice(from, to + 7)
        }
        if (body.length < 12 || (kind === 'pptx' && !/^#/m.test(body))) throw new BrainError('invalid')
        return body
      },
    }, { kind: 'make', signal, budgetMs: 220_000 })
    return value
  }
  /** @returns {Promise<{text: string, name: string}>} */
  return async function make({ kind, goal, title = '' }, { request = goal, signal, tell = () => {} } = {}) {
    tell('make', { kind })
    let text = await ask(kind, JSON.stringify({ request, goal }), { signal })
    if (kind === 'html' && tryPage) for (let tries = 0; tries < 2; tries++) {
      tell('test')
      const errors = await tryPage(text, { signal }).catch(() => [])
      if (!errors.length) break
      tell('repair')
      // A page that was not repaired is still better than none.
      text = await ask(kind, `This page has errors. Repair them and return the whole file again.\nErrors:\n${errors.join('\n').slice(0, 1500)}\n\nFile:\n${text}`, { signal }).catch((error) => {
        signal?.throwIfAborted()
        if (!(error instanceof BrainError)) throw error
        return text
      })
    }
    const first = (kind === 'html' ? /<title>([^<]+)/i.exec(text)?.[1] : text.split('\n').find((line) => line.trim())) ?? ''
    const name = (title || first || goal).replace(/^#+\s*/, '').replace(/[<>:"/\\|?*\u0000-\u001f.،:!؟]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim()
    return { text, name: name || (hasArabic(goal) ? 'ملف جديد' : 'New file') }
  }
}
