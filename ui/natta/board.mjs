// Her pen on the glass in front of everything: circles, arrows, words and whole drawings that appear
// stroke by stroke. The window lets every click through.
const board = document.getElementById('board')
const caption = document.getElementById('caption')
const numbers = document.getElementById('numbers')
const NS = 'http://www.w3.org/2000/svg'
const INK = { blue: '#4db6ff', red: '#ff5d55', yellow: '#ffd23e', green: '#43e38c', white: '#ffffff', black: '#10182c', orange: '#ff9d3b', pink: '#ff7ac8', brown: '#b9794a', purple: '#a98bff', gray: '#aab4c8' }
const node = (name, attributes) => {
  const it = document.createElementNS(NS, name)
  for (const [key, value] of Object.entries(attributes)) key.startsWith('--') ? it.style.setProperty(key, value) : it.setAttribute(key, value)
  return it
}
// A hand never draws the same line twice, and never a perfect one.
let seed = 7
const shake = (by) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * by

function circle(cx, cy, rx, ry) {
  const points = []
  for (let i = 0; i <= 26; i++) {
    const angle = -2.2 + (i / 24) * Math.PI * 2
    const grow = 1 + i * 0.0022
    points.push([cx + Math.cos(angle) * rx * grow + shake(rx * 0.018), cy + Math.sin(angle) * ry * grow + shake(ry * 0.018)])
  }
  return smooth(points)
}
function smooth(points) {
  let d = `M${points[0].map((n) => n.toFixed(1)).join(' ')}`
  for (let i = 1; i < points.length - 1; i++) d += ` Q${points[i].map((n) => n.toFixed(1)).join(' ')} ${((points[i][0] + points[i + 1][0]) / 2).toFixed(1)} ${((points[i][1] + points[i + 1][1]) / 2).toFixed(1)}`
  return d + ` L${points.at(-1).map((n) => n.toFixed(1)).join(' ')}`
}
const line = (x, y, x2, y2) => smooth(Array.from({ length: 7 }, (_, i) => [x + ((x2 - x) * i) / 6 + shake(1.6), y + ((y2 - y) * i) / 6 + shake(1.6)]))

let clock = 0
let ending = 0
function put(item) {
  const [W, H] = [innerWidth, innerHeight]
  const [x, y, x2, y2] = [item.x * W, item.y * H, (item.x2 ?? item.x) * W, (item.y2 ?? item.y) * H]
  const [w, h] = [(item.w ?? 0.06) * W, (item.h ?? 0.06) * H]
  const ink = INK[item.color] ?? INK.blue
  const width = item.width ?? Math.max(3.5, H / 260)
  const stroke = (d, ms) => {
    board.append(node('path', { class: 'ink', d, pathLength: 1, stroke: ink, 'stroke-width': width, '--ink': ink, '--ms': ms + 'ms', '--at': clock + 'ms' }))
    clock += ms * 0.82
  }
  if (item.shape === 'circle') stroke(circle(x, y, w / 2 + 10, h / 2 + 8), 620)
  else if (item.shape === 'box') stroke(`${line(x - w / 2, y - h / 2, x + w / 2, y - h / 2)} ${line(x + w / 2, y - h / 2, x + w / 2, y + h / 2).replace('M', 'L')} ${line(x + w / 2, y + h / 2, x - w / 2, y + h / 2).replace('M', 'L')} ${line(x - w / 2, y + h / 2, x - w / 2, y - h / 2).replace('M', 'L')}`, 700)
  else if (item.shape === 'underline') stroke(line(x - w / 2, y, x + w / 2, y), 380)
  else if (item.shape === 'arrow') {
    const angle = Math.atan2(y2 - y, x2 - x)
    const bend = Math.min(60, Math.hypot(x2 - x, y2 - y) * 0.16)
    const middle = [(x + x2) / 2 - Math.sin(angle) * bend, (y + y2) / 2 + Math.cos(angle) * bend]
    stroke(`M${x} ${y} Q${middle[0]} ${middle[1]} ${x2} ${y2}`, 460)
    const end = Math.atan2(y2 - middle[1], x2 - middle[0])
    const tip = (turn) => `${(x2 - Math.cos(end + turn) * 22).toFixed(1)} ${(y2 - Math.sin(end + turn) * 22).toFixed(1)}`
    stroke(`M${tip(0.5)} L${x2} ${y2} L${tip(-0.5)}`, 200)
  } else if (item.shape === 'path') {
    // A drawing of a thousand by a thousand in the middle of the screen.
    const size = Math.min(W, H) * 0.72
    const group = node('g', { transform: `translate(${(W - size) / 2} ${(H - size) / 2}) scale(${size / 1000})` })
    if (item.fill && INK[item.fill]) group.append(node('path', { class: 'fill', d: item.d, fill: INK[item.fill], 'fill-opacity': 0.5, '--at': clock + 260 + 'ms' }))
    group.append(node('path', { class: 'ink', d: item.d, pathLength: 1, stroke: ink, 'stroke-width': (item.width ?? 7) * (1000 / size) * 0.7, '--ink': ink, '--ms': '520ms', '--at': clock + 'ms' }))
    board.append(group)
    clock += 300
  }
  if (item.text) {
    const size = { s: 24, m: 32, l: 60, xl: 104 }[item.size] ?? 30
    const words = String(item.text).split('\n').flatMap((part) => wrap(part, Math.max(12, Math.floor((W * (item.size === 'xl' ? 0.86 : 0.34)) / (size * 0.52)))))
    const below = item.shape === 'text' ? 0 : item.shape === 'arrow' ? 0 : h / 2 + size + 8
    const [tx, ty] = item.shape === 'arrow' ? [x, y + (y2 > y ? -12 : size + 6)] : [x, y + below]
    const half = Math.max(...words.map((part) => part.length)) * size * 0.27
    const place = Math.min(W - half - 14, Math.max(half + 14, tx))
    const first = ty + words.length * size * 1.35 > H - 20 && item.shape !== 'text' ? y - h / 2 - 16 - (words.length - 1) * size * 1.35 : ty
    const text = node('text', { class: 'word', 'text-anchor': 'middle', direction: /[\u0600-\u06ff]/.test(item.text) ? 'rtl' : 'ltr', '--size': size + 'px', '--ink': ink, '--at': clock + 'ms' })
    words.forEach((part, i) => {
      const row = node('tspan', { x: place, y: first + i * size * 1.35, ...(i === 0 && item.shape === 'text' && { class: 'first' }) })
      row.textContent = part
      text.append(row)
    })
    board.append(text)
    clock += 240
  }
}
function wrap(text, most) {
  const rows = ['']
  for (const word of text.split(' ')) if ((rows.at(-1) + ' ' + word).length > most && rows.at(-1)) rows.push(word)
  else rows[rows.length - 1] = (rows.at(-1) + ' ' + word).trim()
  return rows
}

window.natta.on((op, value) => {
  if (op !== 'board') return
  if (typeof value?.caption === 'string') {
    caption.textContent = value.caption
    caption.classList.toggle('on', Boolean(value.caption))
    return
  }
  if (value?.numbers) {
    numbers.replaceChildren(...value.numbers.flatMap(({ box }) => {
      if (!box) return []
      const part = document.createElement('b')
      Object.assign(part.style, { left: box.left / 10 + '%', top: box.top / 10 + '%', width: (box.right - box.left) / 10 + '%', height: (box.bottom - box.top) / 10 + '%' })
      return [part]
    }), ...value.numbers.map(({ x, y }, i) => {
      const badge = Object.assign(document.createElement('i'), { textContent: String(i + 1) })
      badge.style.left = x * 100 + '%'
      badge.style.top = y * 100 + '%'
      return badge
    }))
    return
  }
  numbers.replaceChildren()
  clearTimeout(ending)
  board.classList.remove('gone')
  if (!value?.add) {
    board.replaceChildren()
    clock = 60
  }
  for (const item of value?.items ?? []) put(item)
  if (value?.clear) board.replaceChildren()
  else if (value?.ms) ending = setTimeout(() => board.classList.add('gone'), value.ms + clock)
})
