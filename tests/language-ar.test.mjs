import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { arEG } from '../ui/ar-eg.mjs'
import { ptBR } from '../ui/pt-br.mjs'
import { actionBeat, classifyReceipt, pauseReasonLabel } from '../src/activity.mjs'
import { STARTER_TIMESTAMP, createStarterQuickActions } from '../src/quick-actions.mjs'
import { formatYieldState } from '../src/yield-policy.mjs'
import { buildTrayMenuTemplate } from '../desktop/tray.mjs'
import { ARABIC_SPOKEN, arabicClip, pickOfflineVoice, summarizeStateForSpeech } from '../desktop/tts.mjs'
import { capsuleStrings } from '../ui/capsule.mjs'
import { guideText } from '../ui/one-shot-guide.mjs'

const slots = (s) => (s.match(/\{\{?\w+\}?\}/g) ?? []).sort()

test('Arabic covers the same interface copy as the other complete language', () => {
  assert.deepEqual(Object.keys(ptBR).filter((key) => !Object.hasOwn(arEG, key)), [])
  for (const [english, arabic] of Object.entries(arEG)) {
    assert.deepEqual(slots(arabic), slots(english), english)
    assert.equal(/^\s/.test(arabic), /^\s/.test(english), 'leading space: ' + english)
    assert.equal(/\p{Script=Han}/u.test(arabic), false, english)
  }
})

test('the Arabic interface is right to left and is the desktop default', async () => {
  globalThis.window = { sky: {} }
  try {
    const ui = await import('../ui/language.mjs?ar-default')
    assert.equal(ui.lang, 'ar')
    assert.equal(ui.pick('Resume', '继续'), 'كمّل')
    assert.equal(ui.t('已停止'), 'وقفت')
    assert.match(ui.t('已完成 8 步操作，请确认进度后点「继续执行」'), /8 خطوة/)
    assert.match(ui.t('无法打开应用：Chrome'), /Chrome/)
    // Text a model wrote is shown as it is.
    assert.equal(ui.t('لقيت الملف'), 'لقيت الملف')
  } finally {
    delete globalThis.window
  }
  assert.match(readFileSync(new URL('../ui/language.mjs', import.meta.url), 'utf8'), /dir = lang === 'ar' \? 'rtl' : 'ltr'/)
})

test('status, tray, capsule and guide copy have no Chinese fallback in Arabic', () => {
  const texts = [
    actionBeat('running', 'click', { lang: 'ar' }), actionBeat('review', 'send', { lang: 'ar' }), pauseReasonLabel('takeover', 'ar'),
    classifyReceipt({ phase: 'done', actions: 1, lang: 'ar' }).shortText,
    formatYieldState({ status: 'countdown', remainingMs: 3000, consecutiveCount: 1 }, { lang: 'ar' }).text,
    formatYieldState({ status: 'manual-required', blockReason: 'target-changed' }, { lang: 'ar' }).text,
    ...buildTrayMenuTemplate({ en: 'ar' }).map((item) => item.label).filter(Boolean),
    ...Object.values(capsuleStrings('ar')).map((v) => (typeof v === 'function' ? v(3) : v)),
    ...Object.values(guideText('ar')).map((v) => (typeof v === 'function' ? v(3) : v)),
    ...createStarterQuickActions(STARTER_TIMESTAMP, 'ar').map((a) => a.name + a.template),
  ]
  for (const text of texts) assert.equal(/\p{Script=Han}/u.test(text), false, text)
  assert.equal(texts.every((text) => /\p{Script=Arabic}|Skydive|Natta/u.test(text)), true)
})

test('Arabic is never read by a voice of another language', () => {
  const english = [{ name: 'Zira', locale: 'en-US', lang: 'en', novelty: false }]
  assert.equal(pickOfflineVoice(english, 'ar', 'win32'), null)
  assert.equal(pickOfflineVoice([...english, { name: 'Hoda', locale: 'ar-EG', lang: 'ar', novelty: false }], 'ar', 'win32').name, 'Hoda')
  for (const text of Object.values(ARABIC_SPOKEN)) assert.equal(readFileSync(arabicClip(text)).toString('latin1', 0, 4), 'RIFF')
  assert.equal(summarizeStateForSpeech({ phase: 'review', messageReview: {} }, { lang: 'ar' }), ARABIC_SPOKEN.send)
})
