// What a person would take from a web page: its text, the products on it, their prices and stars.
// Both functions run inside a sandboxed page, so they may use nothing from outside themselves.

/**
 * @param {Document} doc
 * @param {string} base the address of the page
 */
export function extractPage(doc, base) {
  const clean = (text) => String(text ?? '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00ad]/g, '').replace(/\s+/g, ' ').trim()
  const short = (text, most) => (clean(text).length > most ? clean(text).slice(0, most - 1) + '…' : clean(text))
  const latin = (text) => text.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٬/g, ',').replace(/٫/g, '.')
  const absolute = (href) => {
    try {
      const url = new URL(href, base)
      return /^https?:$/.test(url.protocol) ? url.href : ''
    } catch {
      return ''
    }
  }
  const MONEY = '(?:EGP|E£|L\\.?E\\.?|ج\\.?\\s?م\\.?|جنيه(?:ا| مصري)?|SAR|ر\\.?\\s?س\\.?|ريال|AED|د\\.?\\s?إ\\.?|درهم|KWD|د\\.?\\s?ك\\.?|JOD|دينار|USD|US\\$|\\$|دولار|EUR|€|يورو|GBP|£)'
  const NUMBER = '\\d{1,3}(?:[,. ]\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?'
  const PRICE = new RegExp(`${MONEY}\\s?(?:${NUMBER})|(?:${NUMBER})\\s?${MONEY}`, 'i')
  const priceIn = (text) => PRICE.exec(latin(text))?.[0].trim() ?? ''
  const starsIn = (text) => {
    const said = latin(text)
    const found = /(\d(?:[.,]\d{1,2})?)\s*(?:out of 5|من 5|\/\s?5|stars?\b|نجوم)/i.exec(said)
    const value = Number(found?.[1]?.replace(',', '.'))
    return value > 0 && value <= 5 ? value : 0
  }

  const page = { title: short(doc.title, 160), about: short(doc.querySelector('meta[name="description"], meta[property="og:description"]')?.content, 300), language: doc.documentElement?.lang ?? '', products: [], cards: [], text: '' }

  // ---- what the page says about itself for search engines ----------------------------------------
  const seen = new Set()
  const product = (item) => {
    const offers = [item.offers].flat().filter(Boolean)
    const offer = offers.find((one) => one.price ?? one.lowPrice) ?? offers[0]
    const name = short(item.name, 160)
    if (!name || seen.has(name) || page.products.length >= 24) return
    seen.add(name)
    const price = offer?.price ?? offer?.lowPrice ?? offer?.priceSpecification?.price
    const rating = item.aggregateRating
    page.products.push({
      name,
      ...(price != null && price !== '' && { price: clean(`${price} ${offer.priceCurrency ?? offer.priceSpecification?.priceCurrency ?? ''}`) }),
      ...(Number(rating?.ratingValue) > 0 && { stars: Number(Number(rating.ratingValue).toFixed(1)), votes: Number(rating.reviewCount ?? rating.ratingCount) || 0 }),
      ...(typeof item.brand === 'object' ? item.brand?.name && { brand: short(item.brand.name, 40) } : item.brand && { brand: short(item.brand, 40) }),
      ...(/OutOfStock|SoldOut|Discontinued/i.test(offer?.availability ?? '') && { gone: true }),
      ...(item.description && { about: short(item.description, 240) }),
      url: absolute(item.url ?? offer?.url ?? base) || base,
    })
  }
  const walk = (value, depth = 0) => {
    if (!value || depth > 6) return
    if (Array.isArray(value)) return value.slice(0, 60).forEach((one) => walk(one, depth + 1))
    if (typeof value !== 'object') return
    const type = [value['@type']].flat().join(' ')
    if (/\bProduct(?:Group)?\b/.test(type)) product(value)
    for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity', 'hasVariant', 'itemOffered']) walk(value[key], depth + 1)
  }
  for (const node of [...doc.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20)) {
    try {
      walk(JSON.parse(node.textContent))
    } catch {}
  }

  // ---- lists of things with a price, however the shop builds them -----------------------------------
  const nameOf = (box) => {
    const names = [...box.querySelectorAll('h1, h2, h3, h4, h5, a, [class*="title" i], [class*="name" i], img[alt]')]
      .slice(0, 40).map((node) => clean(node.getAttribute('alt') ?? node.getAttribute('title') ?? node.textContent))
      .filter((text) => text.length >= 8 && text.length <= 260 && !/^[\d\s.,%-]+$|^\(|العروض المستعملة|offers? from|used & new/i.test(text) && !new RegExp(`^${PRICE.source}`, 'i').test(latin(text)))
    // A heading is the name. Failing that, the longest text usually is.
    const heading = [...box.querySelectorAll('h2, h3, h4')].map((node) => clean(node.textContent)).find((text) => text.length >= 8 && text.length <= 260 && !priceIn(text))
    return heading ?? names.sort((a, b) => b.length - a.length).find((text) => !priceIn(text)) ?? ''
  }
  const boxes = new Map()
  const prices = doc.createTreeWalker(doc.body ?? doc.documentElement, 4 /* text */)
  for (let node = prices.nextNode(), n = 0; node && n < 25_000 && boxes.size < 60; node = prices.nextNode(), n++) {
    if (!/[\d٠-٩]/.test(node.data) || !node.parentElement || node.parentElement.closest('script, style, noscript, nav, footer, [hidden]')) continue
    // "2,199" and "جنيه" are often two elements next to each other.
    let box = node.parentElement
    for (let up = 0; up < 3 && !priceIn(box.textContent.slice(0, 200)) && box.parentElement; up++) box = box.parentElement
    if (!priceIn(box.textContent.slice(0, 400))) continue
    for (let up = 0; up < 8 && box.parentElement; up++) {
      const link = box.matches('a[href]') ? box : box.querySelector('a[href]')
      if (link && nameOf(box)) break
      box = box.parentElement
    }
    const text = box.textContent
    if (text.length > 1600 || box === doc.body) continue
    const link = (box.matches('a[href]') ? box : null) ?? box.querySelector('h2 a[href], h3 a[href], h4 a[href]') ?? box.closest('a[href]') ?? box.querySelector('a[href]')
    const url = absolute(link?.getAttribute('href') ?? '')
    if (!url || boxes.has(url)) continue
    const name = nameOf(box)
    if (!name || seen.has(short(name, 160))) continue
    seen.add(short(name, 160))
    const labels = [...box.querySelectorAll('[aria-label]')].slice(0, 12).map((one) => one.getAttribute('aria-label')).join(' ')
    const stars = starsIn(labels + ' ' + text)
    const votes = Number(/\(\s*(\d[\d,]*)\s*\)|(\d[\d,]*)\s*(?:ratings|reviews|تقييم|مراجعة)/i.exec(latin(text + ' ' + labels))?.slice(1).find(Boolean)?.replace(/,/g, '')) || 0
    boxes.set(url, { name: short(name, 160), price: priceIn(text), ...(stars && { stars, votes }), url })
  }
  page.cards = [...boxes.values()].slice(0, 40)

  // ---- the text itself ------------------------------------------------------------------------------
  const root = doc.querySelector('article') ?? doc.querySelector('main, [role="main"]') ?? doc.body ?? doc.documentElement
  const lines = []
  let size = 0
  const said = new Set()
  for (const node of [...root.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, tr, dt, dd, figcaption')].slice(0, 2500)) {
    if (size > 9000) break
    if (node.closest('nav, footer, aside, form, noscript, script, style, [hidden], [aria-hidden="true"], [class*="cookie" i], [class*="related" i], [class*="comment" i]')) continue
    // A list inside a list would be read twice.
    if (node.matches('li') && node.querySelector('li')) continue
    const text = node.matches('tr') ? [...node.cells].map((cell) => clean(cell.textContent)).filter(Boolean).join(' | ') : clean(node.textContent)
    if (text.length < (node.matches('h1, h2, h3, h4, tr, dt, dd') ? 3 : 28) || text.length > 1800 || said.has(text)) continue
    said.add(text)
    lines.push(/^H/.test(node.tagName) ? '# ' + text : text)
    size += text.length
  }
  page.text = lines.join('\n')
  // Pages without paragraphs: a weather box, a scoreboard, a rate.
  if (page.text.length < 300) {
    const copy = root.cloneNode(true)
    for (const node of copy.querySelectorAll('script, style, noscript, nav, footer, svg, form, template')) node.remove()
    page.text = short(copy.textContent, 4000)
  }
  return page
}

/** The results on the page of a search engine: address, title and the few words below it. */
export function extractResults(doc, base) {
  const clean = (text) => String(text ?? '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim()
  const real = (href) => {
    try {
      const url = new URL(href, base)
      // Search engines count clicks through their own address. The real one is inside it.
      const inside = url.searchParams.get('uddg') ?? (url.pathname === '/url' ? url.searchParams.get('q') ?? url.searchParams.get('url') : null) ?? url.searchParams.get('RU')
      if (inside) return new URL(inside).href
      const bing = /\.bing\.com$/.test(url.hostname) && url.pathname.startsWith('/ck/') ? url.searchParams.get('u') : null
      if (bing) return new URL(atob(bing.slice(2).replace(/-/g, '+').replace(/_/g, '/'))).href
      const yahoo = /\/RU=([^/]+)\//.exec(url.href)
      if (yahoo) return new URL(decodeURIComponent(yahoo[1])).href
      return url.href
    } catch {
      return ''
    }
  }
  const own = new URL(base).hostname.split('.').slice(-2).join('.')
  const found = []
  const seen = new Set()
  const add = (link, title, about) => {
    const url = real(link?.getAttribute('href') ?? '')
    if (!/^https?:/.test(url)) return
    const { hostname, pathname } = new URL(url)
    if (hostname.endsWith(own) || seen.has(hostname + pathname)) return
    const name = clean(title)
    if (name.length < 3) return
    seen.add(hostname + pathname)
    found.push({ url, title: name.slice(0, 160), about: clean(about).slice(0, 320) })
  }
  for (const box of doc.querySelectorAll('.result:not(.result--ad), li.b_algo, .snippet[data-type="web"], .algo, div.g, div.MjjYud, .results_links, .results-standard li, article')) {
    const heading = box.querySelector('h2 a[href], h3 a[href], .result__a, a.title, a.heading-serpresult, a:has(h3), a:has(.title), h3')
    const link = heading?.matches('a') ? heading : heading?.closest('a') ?? box.querySelector('a[href]')
    if (!link) continue
    const title = heading?.querySelector?.('h3, .title')?.textContent ?? heading?.textContent ?? link.textContent
    add(link, title, box.querySelector('.result__snippet, .b_caption p, .snippet-description, .generic-snippet, .compText, .VwiC3b, p.s, p')?.textContent)
    if (found.length >= 12) break
  }
  // An unknown layout: every link with a proper name that leaves the search engine.
  if (found.length < 3) for (const link of doc.querySelectorAll('a[href]')) {
    if (clean(link.textContent).length >= 22) add(link, link.querySelector('h3')?.textContent ?? link.textContent, '')
    if (found.length >= 12) break
  }
  return found
}
