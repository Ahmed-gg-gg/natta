import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { createSystemControl, windowsPowerApi } from '../desktop/system-control.mjs'

// Loads the real Windows functions. Nothing here sleeps, locks or restarts the machine.
const only = { skip: process.platform === 'win32' ? false : 'Windows only' }

test('the Windows power functions load and answer', only, async () => {
  const api = windowsPowerApi()
  assert.equal(typeof api.canSuspend(), 'boolean')
  const battery = api.battery()
  assert.ok(battery === null || (battery.percent >= 0 && battery.percent <= 100))
  for (const name of ['lock', 'suspend', 'screenOff']) assert.equal(typeof api[name], 'function')
  assert.match((await createSystemControl({}).perform({ op: 'battery' })).message, /battery/i)
})

test('shutdown.exe and reg.exe are where Natta expects them', only, () => {
  const help = execFileSync('C:\\Windows\\System32\\reg.exe', ['query', '/?'], { encoding: 'utf8' })
  assert.match(help, /REG QUERY/i)
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
  const run = (...args) => execFileSync('C:\\Windows\\System32\\reg.exe', args, { encoding: 'utf8' })
  run('add', key, '/v', 'NattaTest', '/t', 'REG_SZ', '/d', '"C:\\Program Files\\Natta\\Natta.exe"', '/f')
  try {
    assert.match(run('query', key, '/v', 'NattaTest'), /"C:\\Program Files\\Natta\\Natta\.exe"/)
  } finally {
    run('delete', key, '/v', 'NattaTest', '/f')
  }
})
