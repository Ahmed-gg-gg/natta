// Own commands, what she remembers, and lists: kept on this computer, never a secret.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createMemory, isSecret } from '../desktop/memory.mjs'
import { createRoutines, readWhen } from '../desktop/routines.mjs'

const place = (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'natta-keep-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}
const timers = { every: () => ({}), stop: () => {} }

test('a command of the person runs what they said, however they start it, and survives a restart', (t) => {
  const directory = place(t)
  const ran = []
  const make = () => createRoutines({ directory, run: ({ request }) => ran.push(request), timers })
  const routines = make()
  assert.ok(routines.add({ say: 'وضع الشغل', request: 'افتحي زوم وكروم ووطي الصوت' }))
  for (const said of ['وضع الشغل', 'شغلي وضع الشغل', 'نطة شغلي وضع الشغل'.slice(4), 'ابدئي وضع الشغل']) assert.equal(make().find(said)?.request, 'افتحي زوم وكروم ووطي الصوت', said)
  for (const said of ['الشغل', 'افتحي زوم', 'وضع المذاكرة', '']) assert.equal(routines.find(said), null, said)
  // The same words again mean something new.
  routines.add({ say: 'وضع الشغل', request: 'افتحي إيدج' })
  assert.deepEqual(routines.list().map(({ request }) => request), ['افتحي إيدج'])
  assert.deepEqual(routines.phrases(), [{ text: 'وضع الشغل' }])
  routines.turn(routines.list()[0].id, false)
  assert.equal(routines.find('وضع الشغل'), null)
  assert.equal(routines.remove('وضع الشغل'), 1)
  assert.deepEqual(make().list(), [])
  assert.equal(routines.add({ say: 'ا', request: 'افتحي إيدج' }), null)
  assert.equal(routines.add({ say: 'وضع', request: '' }), null)
})

test('at a time, on some days, once, and not hours later', (t) => {
  let clock = new Date(2026, 11, 29, 8, 59, 30).getTime() // a Tuesday
  let free = true
  const ran = []
  const routines = createRoutines({ directory: place(t), run: ({ request }) => ran.push(request), now: () => clock, isFree: () => free, timers })
  routines.add({ request: 'قولي لي الجو', when: { time: '9:00' } })
  routines.add({ request: 'افتحي الإيميل', when: { time: '09:00', days: [2] } })
  routines.add({ request: 'لا', when: { time: '09:00', days: [5] } })
  routines.begin()
  routines.check()
  assert.deepEqual(ran, [])
  free = false
  clock += 40_000
  routines.check()
  assert.deepEqual(ran, [], 'she is busy')
  free = true
  clock += 60_000
  routines.check()
  assert.deepEqual(ran, ['افتحي الإيميل، وبعدين قولي لي الجو'])
  routines.check()
  clock += 5 * 3_600_000
  routines.check()
  assert.equal(ran.length, 1)
  // The computer slept over it.
  clock = new Date(2026, 11, 30, 14, 0).getTime()
  routines.check()
  assert.equal(ran.length, 1)
})

test('when the computer starts, and when the battery runs low', (t) => {
  const ran = []
  const routines = createRoutines({ directory: place(t), run: ({ request }) => ran.push(request), timers })
  routines.add({ request: 'افتحي الواتساب', when: { start: true } })
  routines.add({ request: 'فكريني بالشاحن', when: { battery: 20 } })
  routines.begin({ fresh: false })
  assert.deepEqual(ran, [])
  routines.begin({ fresh: true })
  assert.deepEqual(ran, ['افتحي الواتساب'])
  for (const [percent, charging] of [[50, false], [20, false], [19, false], [18, true], [17, false]]) routines.battery(percent, charging)
  assert.deepEqual(ran.slice(1), ['فكريني بالشاحن', 'فكريني بالشاحن'])
  assert.deepEqual([readWhen({ time: '25:00' }), readWhen({ time: '7:05', days: [0, 1, 2, 3, 4, 5, 6] }), readWhen('x'), readWhen({ battery: 200 })], [null, { time: '07:05', days: [] }, null, null])
})

test('facts are kept in the words of the person, secrets are not, and nonsense in the file does no harm', (t) => {
  const directory = place(t)
  const memory = createMemory({ directory })
  assert.equal(memory.remember('مديري اسمه أحمد سمير'), true)
  assert.equal(memory.remember('مديري اسمه احمد سمير'), true)
  assert.equal(memory.remember('أنا بشجع الأهلي'), true)
  for (const secret of ['باسورد الفيسبوك 1234', 'كلمة السر بتاعتي قطة', 'رقم الفيزا 4111 1111 1111 1111', '4111111111111111']) {
    assert.equal(isSecret(secret), true, secret)
    assert.equal(memory.remember(secret), false, secret)
  }
  assert.deepEqual(createMemory({ directory }).facts(), ['مديري اسمه احمد سمير', 'أنا بشجع الأهلي'])
  assert.equal(memory.forget('مديري'), 1)
  assert.equal(memory.forget('حاجة مش موجودة'), 0)
  assert.equal(memory.forget(), 1)
  assert.doesNotMatch(readFileSync(join(directory, 'memory.json'), 'utf8'), /4111|قطة/)
  writeFileSync(join(directory, 'memory.json'), '{broken')
  assert.deepEqual(createMemory({ directory }).facts(), [])
})

test('the name somebody has in WhatsApp is found once', (t) => {
  const memory = createMemory({ directory: place(t) })
  assert.equal(memory.nameOf('whatsapp', 'ماما'), '')
  memory.nameIs('whatsapp', 'ماما', 'Mama ❤️')
  memory.nameIs('whatsapp', 'أحمد', 'احمد')
  assert.deepEqual([memory.nameOf('whatsapp', 'ماما'), memory.nameOf('telegram', 'ماما'), memory.nameOf('whatsapp', 'أحمد')], ['Mama ❤️', '', ''])
})

test('lists: add, show, take away, forget', (t) => {
  const directory = place(t)
  const memory = createMemory({ directory })
  assert.deepEqual(memory.addTo('الطلبات', ['لبن', 'عيش', 'لبن']).items, ['لبن', 'عيش', 'لبن'].slice(0, 2).concat('لبن').filter((item, i, all) => all.indexOf(item) === i))
  memory.addTo('المذاكرة', 'كيميا')
  assert.deepEqual(memory.addTo('طلبات', 'جبنة بيضا').items, ['لبن', 'عيش', 'جبنة بيضا'])
  assert.deepEqual(memory.takeFrom('الطلبات', ['اللبن', 'الجبنة']).items, ['عيش'])
  assert.equal(memory.takeFrom('مفيش', 'لبن'), null)
  assert.deepEqual(createMemory({ directory }).lists().map(({ name }) => name), ['الطلبات', 'المذاكرة'])
  assert.equal(memory.dropList('الطلبات').name, 'الطلبات')
  assert.equal(memory.list('الطلبات'), null)
  assert.equal(memory.list().name, 'المذاكرة')
})
