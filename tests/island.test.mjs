import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createCapsuleLayoutManager } from '../desktop/capsule-layout.mjs'
import { createIslandStart } from '../desktop/island-start.mjs'
import { deriveCapsuleState } from '../ui/capsule.mjs'
import { islandFace, voiceLevel } from '../ui/island.mjs'

const face = (snapshot, extra = {}) => islandFace({ view: deriveCapsuleState(snapshot), ...extra })

test('the island stays small unless there is something to read or decide', () => {
  assert.deepEqual(face({ phase: 'idle' }), { size: 'idle', kind: 'idle' })
  assert.deepEqual(face({ phase: 'idle', micOn: true }), { size: 'busy', kind: 'listening' })
  assert.deepEqual(face({ phase: 'idle', micOn: true }, { hearing: true }), { size: 'busy', kind: 'hearing' })
  assert.deepEqual(face({ phase: 'idle', micOn: true }, { hearing: true, preparing: true }), { size: 'busy', kind: 'preparing' })
  assert.deepEqual(face({ phase: 'done', text: 'كتمت الصوت.' }), { size: 'busy', kind: 'done' })
  assert.deepEqual(face({ phase: 'done', text: 'س'.repeat(80) }), { size: 'card', kind: 'done' })
  assert.deepEqual(face({ phase: 'done', text: 'تم' }, { rested: true }), { size: 'idle', kind: 'idle' })
})

test('it keeps one size while the model looks at the screen', () => {
  assert.equal(face({ phase: 'thinking' }).size, face({ phase: 'running', text: 'كتابة' }).size)
})

test('an approval always shows, even over an open card', () => {
  assert.equal(face({ phase: 'review', text: 'قفل الجهاز', id: 1 }, { open: true, dismissed: true }).kind, 'review')
  assert.equal(face({ phase: 'done', text: 'تم' }, { queue: { held: { reason: 'failed' } } }).kind, 'held')
})

test('the light follows the voice and ignores a quiet room', () => {
  const tone = (amplitude) => Float32Array.from({ length: 160 }, (_, i) => amplitude * Math.sin(i / 3))
  assert.equal(voiceLevel(new Float32Array(160)), 0)
  assert.ok(voiceLevel(tone(0.002)) < 0.1)
  assert.ok(voiceLevel(tone(0.1)) > 0.7)
  assert.equal(voiceLevel(tone(1)), 1)
})

test('it sits at the top centre of whichever screen is used, at its exact size', () => {
  const displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, { id: 2, bounds: { x: -1280, y: 0, width: 1280, height: 720 }, workArea: { x: -1280, y: 0, width: 1280, height: 720 } }]
  const manager = createCapsuleLayoutManager({ screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0] }, platform: 'win32', island: true })
  assert.deepEqual(manager.computeBounds({ display: displays[0], mode: 'capsule', width: 200, contentHeight: 67 }).bounds, { x: 860, y: 0, width: 200, height: 67 })
  assert.deepEqual(manager.computeBounds({ display: displays[1], mode: 'capsule', width: 200, contentHeight: 67 }).bounds, { x: -740, y: 0, width: 200, height: 67 })
})

test('the next launch repeats the last start, without turbo or anything private', () => {
  const directory = mkdtempSync(join(tmpdir(), 'natta-island-'))
  try {
    const first = createIslandStart(directory)
    assert.equal(first.settings(), null)
    assert.equal(first.remember({ mode: 'vision', brain: 'single', askPolicy: 'turbo', incremental: true, token: 'secret', region: { x: 1 } }), true)
    assert.equal(first.remember({ mode: 'vision', askPolicy: 'smart' }), false)
    const again = createIslandStart(directory)
    assert.deepEqual(again.settings(), { mode: 'vision', brain: 'single', askPolicy: 'smart' })
    again.setEnabled(false)
    assert.equal(createIslandStart(directory).settings(), null)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
