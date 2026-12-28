// Small answers that public services give without an account: the weather, money, prayer times, football,
// holidays, free games, verses and radio stations. All of them were tried before they came in here.
import { normalizeArabic, hasArabic } from '../src/arabic.mjs'

// The places people ask about most, so that no second service has to know them.
const PLACES = [
  [['القاهرة', 'cairo', 'مصر'], 30.04, 31.24], [['الجيزة', 'giza', '6 اكتوبر', 'اكتوبر'], 29.98, 31.13], [['الإسكندرية', 'اسكندرية', 'alexandria'], 31.2, 29.92],
  [['بورسعيد', 'port said'], 31.26, 32.3], [['السويس', 'suez'], 29.97, 32.55], [['الإسماعيلية', 'اسماعيلية', 'ismailia'], 30.6, 32.27], [['المنصورة', 'mansoura'], 31.04, 31.38],
  [['طنطا', 'tanta', 'الغربية'], 30.79, 31.0], [['الزقازيق', 'zagazig', 'الشرقية'], 30.59, 31.5], [['دمياط', 'damietta', 'راس البر'], 31.42, 31.81], [['دمنهور', 'damanhur', 'البحيرة'], 31.04, 30.47],
  [['كفر الشيخ', 'kafr el sheikh', 'kafr elsheikh'], 31.11, 30.94], [['بنها', 'benha', 'القليوبية'], 30.46, 31.18], [['شبين الكوم', 'المنوفية', 'shibin el kom'], 30.55, 31.01],
  [['الفيوم', 'fayoum', 'faiyum'], 29.31, 30.84], [['بني سويف', 'beni suef'], 29.07, 31.1], [['المنيا', 'minya'], 28.1, 30.75], [['أسيوط', 'asyut', 'assiut'], 27.18, 31.18],
  [['سوهاج', 'sohag'], 26.56, 31.69], [['قنا', 'qena'], 26.16, 32.72], [['الأقصر', 'luxor'], 25.69, 32.64], [['أسوان', 'aswan'], 24.09, 32.9], [['الغردقة', 'hurghada'], 27.26, 33.81],
  [['شرم الشيخ', 'شرم', 'sharm el sheikh', 'sharm'], 27.92, 34.33], [['دهب', 'dahab'], 28.5, 34.51], [['مرسى مطروح', 'مطروح', 'marsa matruh', 'matrouh'], 31.35, 27.24], [['العلمين', 'الساحل الشمالي', 'الساحل', 'el alamein', 'alamein'], 30.83, 28.95],
  [['العريش', 'arish'], 31.13, 33.8], [['مكة', 'mecca', 'makkah'], 21.39, 39.86], [['المدينة المنورة', 'medina', 'madinah'], 24.47, 39.61], [['جدة', 'jeddah'], 21.49, 39.19], [['الرياض', 'riyadh'], 24.71, 46.68], [['دبي', 'dubai'], 25.2, 55.27],
]
const plain = (name) => normalizeArabic(name).toLowerCase().replace(/^(?:مدينه|محافظه) /, '').trim()
const known = new Map(PLACES.flatMap(([names, lat, lon]) => names.map((name) => [plain(name), { name: names[0], at: [lat, lon] }])))
/** A place on the list above, by its Arabic or English name. */
export const placeNamed = (name) => known.get(plain(name)) ?? (hasArabic(name) ? known.get('ال' + plain(name)) : undefined) ?? null

const SKY = [
  [[0], 'صحو', 'شمس صافية'], [[1, 2], 'قليل السحب', 'صافي وفيه سحاب بسيط'], [[3], 'غيوم', 'مغيّم'], [[45, 48], 'شبورة', 'شبورة'], [[51, 53, 55, 56, 57], 'رذاذ', 'مطر خفيف جدًا'],
  [[61, 80], 'مطر خفيف', 'مطر خفيف'], [[63, 81], 'مطر', 'مطر'], [[65, 82, 66, 67], 'مطر شديد', 'مطر شديد'], [[71, 73, 75, 77, 85, 86], 'ثلج', 'تلج'], [[95, 96, 99], 'رعد', 'مطر ورعد'],
]
const sky = (code) => SKY.find(([codes]) => codes.includes(code))?.[2] ?? ''
const DAYS = ['النهارده', 'بكرة', 'بعد بكرة']

/** @param {(url: string, options?: object) => Promise<object>} getJson */
export function createFacts({ getJson, region }) {
  async function find(place, signal) {
    if (!place) return { name: region.cityArabic, at: region.at }
    const near = placeNamed(place)
    if (near) return near
    const { results } = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&format=json&language=ar&name=${encodeURIComponent(place)}`, { signal })
    if (!results?.length) return null
    return { name: results[0].name, at: [results[0].latitude, results[0].longitude] }
  }

  async function weather({ place = '', day = 0 }, { signal } = {}) {
    const where = await find(place, signal)
    if (!where) return { ok: false, text: `مش لاقية مكان اسمه ${place}.` }
    const [lat, lon] = where.at
    const data = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`, { signal })
    const { daily, current } = data
    const at = Math.min(day, daily.time.length - 1)
    const [most, least, rain] = [daily.temperature_2m_max[at], daily.temperature_2m_min[at], daily.precipitation_probability_max[at] ?? 0]
    const when = DAYS[at] ?? 'يوم ' + new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long' }).format(new Date(daily.time[at] + 'T12:00'))
    const now = at === 0 && current ? `${Math.round(current.temperature_2m)}° دلوقتي و${sky(current.weather_code)}. ` : ''
    const advice = rain >= 50 ? ' خد شمسية معاك.' : least <= 10 ? ' البس تقيل بالليل.' : most >= 38 ? ' اشرب مياه كتير.' : ''
    return {
      ok: true,
      text: `${where.name} ${when}: ${now}العظمى ${Math.round(most)}° والصغرى ${Math.round(least)}°${at === 0 && current ? '' : `، ${sky(daily.weather_code[at])}`}${rain >= 20 ? `، وفرصة مطر ${rain}%` : ''}.${advice}`,
      sources: [{ site: 'open-meteo.com', url: 'https://open-meteo.com/' }],
    }
  }

  const COIN = { USD: ['الدولار', 'دولار'], EUR: ['اليورو', 'يورو'], SAR: ['الريال السعودي', 'ريال'], KWD: ['الدينار الكويتي', 'دينار'], AED: ['الدرهم الإماراتي', 'درهم'], GBP: ['الإسترليني', 'إسترليني'], QAR: ['الريال القطري', 'ريال قطري'], OMR: ['الريال العماني', 'ريال عماني'], JOD: ['الدينار الأردني', 'دينار أردني'], TRY: ['الليرة التركية', 'ليرة'], EGP: ['الجنيه', 'جنيه'], CNY: ['اليوان', 'يوان'], JPY: ['الين', 'ين'], CAD: ['الدولار الكندي', 'دولار كندي'] }
  // What banks and gold dealers in Egypt really ask for, collected by Daleelak.
  const DALEELAK = [{ site: 'getdaleelak.com', url: 'https://getdaleelak.com' }]
  async function inEgypt(asset, signal) {
    const { assets } = await getJson(`https://getdaleelak.com/api/v1/feed.json?asset=${asset}`, { signal })
    const { sell, buy } = assets[0].directions
    if (!(sell.best.value > 0) || !(buy.best.value > 0)) throw Error('empty')
    return { sell: sell.best, buy: buy.best }
  }
  async function gold({ karat = 21 }, { signal } = {}) {
    const { sell, buy } = await inEgypt(`gold-${karat}k`, signal)
    return { ok: true, text: `جرام الدهب عيار ${karat} النهارده بـ ${show(Math.round(sell.value))} جنيه من غير المصنعية.`, points: [`لو هتشتري: ${show(Math.round(sell.value))} جنيه · ${sell.sellerAr ?? sell.seller}`, `لو هتبيع: ${show(Math.round(buy.value))} جنيه · ${buy.sellerAr ?? buy.seller}`], sources: DALEELAK }
  }

  const PRAYERS = { fajr: ['Fajr', 'الفجر'], dhuhr: ['Dhuhr', 'الضهر'], asr: ['Asr', 'العصر'], maghrib: ['Maghrib', 'المغرب'], isha: ['Isha', 'العشا'] }
  const twelve = (time) => {
    const [h, m] = time.split(':').map(Number)
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`
  }
  /** Method 5 is the Egyptian General Authority of Survey, 4 is Umm al-Qura. */
  async function prayer({ name = '', place = '' }, { signal, now = new Date() } = {}) {
    const where = await find(place, signal)
    if (!where) return { ok: false, text: `مش لاقية مكان اسمه ${place}.` }
    const { data } = await getJson(`https://api.aladhan.com/v1/timings/${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}?latitude=${where.at[0]}&longitude=${where.at[1]}&method=${region.code === 'SA' ? 4 : 5}`, { signal })
    const times = Object.entries(PRAYERS).map(([key, [id, arabic]]) => ({ key, arabic, time: data.timings[id].slice(0, 5) }))
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const next = times.find(({ time }) => time > clock)
    const sources = [{ site: 'aladhan.com', url: 'https://aladhan.com' }]
    const wanted = times.find(({ key }) => key === name)
    if (wanted) return { ok: true, text: `${wanted.arabic} في ${where.name} الساعة ${twelve(wanted.time)}.`, sources }
    return { ok: true, text: next ? `الصلاة الجاية ${next.arabic} الساعة ${twelve(next.time)} في ${where.name}.` : `مواعيد الصلاة في ${where.name}:`, points: times.map(({ arabic, time }) => `${arabic} ${twelve(time)}`), sources }
  }

  const SLUG = { USD: 'us-dollar', EUR: 'euro', GBP: 'british-pound', SAR: 'saudi-riyal', AED: 'uae-dirham', KWD: 'kuwaiti-dinar', CAD: 'canadian-dollar', QAR: 'qatari-riyal', OMR: 'omani-rial', JOD: 'jordanian-dinar', CNY: 'chinese-yuan' }
  const show = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 2 : 4 }).format(n)
  async function money({ from, to = '', amount = 1 }, { signal } = {}) {
    to ||= from === region.currency ? 'USD' : region.currency
    if (to === 'EGP' && SLUG[from]) try {
      const { sell, buy } = await inEgypt(SLUG[from], signal)
      return {
        ok: true, text: amount === 1 ? `${COIN[from][0]} النهارده بـ ${show(sell.value)} جنيه.` : `${show(amount)} ${COIN[from][1]} = ${show(amount * buy.value)} جنيه.`,
        points: [`البنك يبيعهولك بـ ${show(sell.value)} · ${sell.sellerAr ?? sell.seller}`, `والبنك يشتريه منك بـ ${show(buy.value)} · ${buy.sellerAr ?? buy.seller}`], sources: DALEELAK,
      }
    } catch {
      signal?.throwIfAborted()
    }
    const { rates, time_last_update_unix: at } = await getJson(`https://open.er-api.com/v6/latest/${from}`, { signal })
    const rate = rates?.[to]
    if (!(rate > 0)) return { ok: false, text: 'مش لاقية سعر العملة دي.' }
    const [name, one] = COIN[from] ?? [from, from]
    const other = COIN[to]?.[1] ?? to
    const old = at && Date.now() / 1000 - at > 36 * 3600 ? ' (سعر قديم شوية)' : ''
    return {
      ok: true,
      text: (amount === 1 ? `${name} النهارده بـ ${show(rate)} ${other}` : `${show(amount)} ${one} = ${show(amount * rate)} ${other}`) + old + '. السعر في البنك بيفرق حاجة بسيطة.',
      sources: [{ site: 'exchangerate-api.com', url: 'https://www.exchangerate-api.com' }],
    }
  }

  // ---- football: TheSportsDB, whose public key is 123 ------------------------------------------------
  const SPORTS = 'https://www.thesportsdb.com/api/v1/json/123/'
  const SPORTS_SOURCE = [{ site: 'thesportsdb.com', url: 'https://www.thesportsdb.com' }]
  const LEAGUES = { 'egyptian premier league': [4829, 'الدوري المصري'], 'english premier league': [4328, 'الدوري الإنجليزي'], 'spanish la liga': [4335, 'الدوري الإسباني'], 'italian serie a': [4332, 'الدوري الإيطالي'], 'german bundesliga': [4331, 'الدوري الألماني'], 'french ligue 1': [4334, 'الدوري الفرنسي'], 'uefa champions league': [4480, 'دوري أبطال أوروبا'], 'saudi pro league': [4668, 'الدوري السعودي'] }
  const leagueOf = (name) => Object.entries(LEAGUES).find(([key]) => key === name.toLowerCase() || key.includes(name.toLowerCase().replace(/^the /, '')) || name.toLowerCase().includes(key))?.[1] ?? null
  const arabic = (team) => TEAMS[team] ?? team
  const kickoff = (event) => new Date(/Z|[+-]\d\d:/.test(event.strTimestamp ?? '') ? event.strTimestamp : `${event.strTimestamp ?? event.dateEvent + 'T' + (event.strTime || '00:00:00')}Z`)
  const scored = (event) => event.intHomeScore !== null && event.intHomeScore !== undefined && event.intHomeScore !== ''
  const dayOf = (at, now) => {
    const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
    return { '-1': 'امبارح', 0: 'النهارده', 1: 'بكرة', 2: 'بعد بكرة' }[days] ?? new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }).format(at)
  }
  const hour = (at) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }).format(at)
  const score = (event) => `${arabic(event.strHomeTeam)} ${event.intHomeScore} - ${event.intAwayScore} ${arabic(event.strAwayTeam)}`
  async function football({ what = 'match', team = '', league = '' }, { signal, now = new Date() } = {}) {
    const get = (path) => getJson(SPORTS + path, { signal })
    if (what !== 'match' || !team) {
      const [id, name] = leagueOf(league || 'egyptian premier league') ?? []
      if (!id) return { ok: false, text: 'مش عارفة الدوري ده.' }
      if (what === 'table') {
        const season = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1
        const { table } = await get(`lookuptable.php?l=${id}&s=${season}-${season + 1}`)
        if (!table?.length) return { ok: false, text: `مش لاقية ترتيب ${name} دلوقتي.` }
        return { ok: true, text: `${arabic(table[0].strTeam)} أول ${name} بـ ${table[0].intPoints} نقطة.`, points: table.slice(0, 8).map((row) => `${row.intRank}. ${arabic(row.strTeam)} · ${row.intPoints} نقطة من ${row.intPlayed} ماتش`), sources: SPORTS_SOURCE }
      }
      const { events } = await get(`eventsday.php?d=${now.toISOString().slice(0, 10)}&l=${id}`)
      if (!events?.length) return { ok: true, text: `مفيش ماتشات النهارده في ${name}.`, sources: SPORTS_SOURCE }
      return { ok: true, text: `ماتشات ${name} النهارده:`, points: events.slice(0, 10).map((event) => (scored(event) ? score(event) : `${arabic(event.strHomeTeam)} × ${arabic(event.strAwayTeam)} الساعة ${hour(kickoff(event))}`)), sources: SPORTS_SOURCE }
    }
    const { teams } = await get(`searchteams.php?t=${encodeURIComponent(team)}`)
    const clubs = (teams ?? []).filter(({ strSport }) => strSport === 'Soccer')
    // Clubs share names. The one of this country is meant, and not the women or the second team.
    const club = clubs.find(({ strCountry, strTeam }) => strCountry === region.country && !/women|ladies|u\d\d|\bII\b/i.test(strTeam)) ?? clubs[0]
    if (!club) return { ok: false, text: `مش لاقية فريق اسمه ${team}.` }
    const [last, next] = await Promise.all([get(`eventslast.php?id=${club.idTeam}`).then(({ results }) => results), get(`eventsnext.php?id=${club.idTeam}`).then(({ events }) => events)].map((one) => one.then((list) => list ?? [], () => (signal?.throwIfAborted(), []))))
    const events = [...new Map([...last, ...next].map((event) => [event.idEvent, event])).values()].map((event) => ({ ...event, at: kickoff(event) })).sort((a, b) => a.at - b.at)
    const done = events.filter((event) => event.at <= now && scored(event)).at(-1)
    const coming = events.find((event) => event.at > now)
    if (!done && !coming) return { ok: false, text: `مش لاقية ماتشات لـ ${arabic(club.strTeam)} دلوقتي.` }
    // A match with a score that began less than two hours ago may still be going on.
    const live = done && now - done.at < 125 * 60_000 && !/finished|^ft$|aet|pen/i.test(done.strStatus ?? '')
    const nextText = coming ? `الماتش الجاي: ${arabic(coming.strHomeTeam)} × ${arabic(coming.strAwayTeam)}، ${dayOf(coming.at, now)} الساعة ${hour(coming.at)}.` : ''
    return {
      ok: true, text: done ? `${live ? 'الماتش شغال دلوقتي' : `آخر ماتش ${dayOf(done.at, now)}`}: ${score(done)}.` : nextText,
      points: [done && arabicCup(done.strLeague), done && nextText].filter(Boolean), sources: SPORTS_SOURCE,
    }
  }
  const arabicCup = (name) => Object.entries(LEAGUES).find(([key]) => key === name?.toLowerCase())?.[1][1] ?? CUPS[name] ?? name ?? ''

  const COINS = { bitcoin: 'البيتكوين', ethereum: 'الإيثريوم', tether: 'التيثر', solana: 'السولانا', ripple: 'الريبل', dogecoin: 'الدوج كوين', binancecoin: 'بي إن بي', cardano: 'الكاردانو', tron: 'الترون', 'the-open-network': 'التون' }
  async function crypto({ coin = 'bitcoin' }, { signal } = {}) {
    const id = coin.toLowerCase().trim().replace(/\s+/g, '-')
    const data = await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd,egp&include_24hr_change=true`, { signal })
    const price = data[id]
    if (!(price?.usd > 0)) return { ok: false, text: 'مش لاقية العملة دي.' }
    const change = price.usd_24h_change ?? 0
    return { ok: true, text: `${COINS[id] ?? coin} دلوقتي بـ ${show(price.usd)} دولار${price.egp ? `، يعني ${show(price.egp)} جنيه` : ''}. ${Math.abs(change) < 0.1 ? 'ثابت' : `${change > 0 ? 'طالع' : 'نازل'} ${Math.abs(change).toFixed(1)}%`} في آخر يوم.`, sources: [{ site: 'coingecko.com', url: `https://www.coingecko.com/en/coins/${id}` }] }
  }

  async function holidays(_step, { signal, now = new Date() } = {}) {
    const list = await getJson(`https://date.nager.at/api/v3/NextPublicHolidays/${region.code}`, { signal })
    const days = list.filter(({ date }) => new Date(date + 'T23:59') >= now).map(({ date, localName, name }) => ({ name: HOLIDAYS[name] ?? (hasArabic(localName) ? localName : HOLIDAYS[localName] ?? localName), at: new Date(date + 'T12:00') }))
    if (!days.length) return { ok: false, text: 'مش لاقية الإجازات الجاية.' }
    const [first, ...rest] = days
    return { ok: true, text: `الإجازة الجاية ${first.name}، ${dayOf(first.at, now)}.`, points: [...rest.slice(0, 5).map(({ name, at }) => `${name} · ${dayOf(at, now)}`), 'المواعيد دي ممكن تتنقل بقرار من الحكومة.'], sources: [{ site: 'date.nager.at', url: 'https://date.nager.at' }] }
  }

  /** Games that cost money on other days and are given away now. */
  async function games(_step, { signal } = {}) {
    const list = await getJson('https://www.gamerpower.com/api/giveaways?platform=pc&type=game&sort-by=popularity', { signal })
    const found = (Array.isArray(list) ? list : []).filter(({ status, title }) => status !== 'Expired' && title).slice(0, 5).map(({ title, worth, open_giveaway_url: url, platforms, end_date: end }) => {
      const store = /\(([^)]+)\)/.exec(title)?.[1] ?? String(platforms).split(',').map((one) => one.trim()).find((one) => one && one !== 'PC') ?? 'PC'
      return { name: title.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/(?:\s*(?:Giveaway|Key))+\s*$/i, '').trim().slice(0, 70), price: /^\$\d/.test(worth) ? `ببلاش بدل ${worth}` : 'ببلاش', why: /^\d/.test(end) ? `لحد ${end.slice(0, 10)}` : '', url, site: store }
    }).filter(({ url }) => /^https:\/\/www\.gamerpower\.com\//.test(url))
    if (!found.length) return { ok: false, text: 'مش لاقية ألعاب ببلاش دلوقتي.' }
    return { ok: true, text: 'الألعاب دي ببلاش دلوقتي. دوس على أي واحدة وخدها:', others: found, items: found, sources: [{ site: 'gamerpower.com', url: 'https://www.gamerpower.com' }] }
  }

  /** The exact words of a verse. Never out of a model's memory. */
  async function quran({ ayah }, { signal } = {}) {
    const { data } = await getJson(`https://api.alquran.cloud/v1/ayah/${ayah}/editions/quran-uthmani,ar.muyassar`, { signal })
    const [verse, meaning] = data ?? []
    if (!verse?.text) return { ok: false, text: 'مش لاقية الآية دي.' }
    return { ok: true, text: `﴿${verse.text.replace(/^\ufeff/, '').trim()}﴾`, points: [`${verse.surah.name} · آية ${verse.numberInSurah}`, ...(meaning?.text ? [`التفسير الميسر: ${meaning.text}`] : [])], sources: [{ site: 'alquran.cloud', url: 'https://alquran.cloud' }] }
  }

  /** Radio stations by name, the most liked first. */
  async function stations({ name = '', english = '' }, { signal } = {}) {
    const find = (words, country) => getJson(`https://de1.api.radio-browser.info/json/stations/search?name=${encodeURIComponent(words)}${country ? '&countrycode=' + country : ''}&hidebroken=true&order=votes&reverse=true&limit=12`, { signal }).catch(() => (signal?.throwIfAborted(), []))
    const words = [...new Set([name, english].map((one) => one.trim()).filter((one) => one.length > 1))]
    const near = (await Promise.all(words.map((one) => find(one, region.code)))).flat()
    const found = near.length ? near : (await Promise.all(words.map((one) => find(one)))).flat()
    // The address behind the redirects often carries a pass that is only good for a minute.
    return found.filter(({ url, hls }) => !hls && /^https?:/.test(url ?? '')).map(({ name: title, url, url_resolved: other }) => ({ name: title.replace(/\s+/g, ' ').trim().slice(0, 60), url: /\.(?:pls|m3u8?|asx)(?:$|\?)/i.test(url) && other ? other : url }))
  }
  return { weather, money, gold, prayer, football, crypto, holidays, games, quran, stations }
}

// The names a person here knows them by.
const TEAMS = {
  'Al Ahly': 'الأهلي', Zamalek: 'الزمالك', Pyramids: 'بيراميدز', 'Al Ittihad Alexandria': 'الاتحاد السكندري', 'Al Masry': 'المصري', Ismaily: 'الإسماعيلي', 'Ceramica Cleopatra': 'سيراميكا كليوباترا', Smouha: 'سموحة', ENPPI: 'إنبي', 'El Gouna': 'الجونة', 'Ghazl El Mahalla': 'غزل المحلة',
  'Modern Sport': 'مودرن سبورت', 'National Bank of Egypt': 'البنك الأهلي', Petrojet: 'بتروجت', 'Talaea El Gaish': 'طلائع الجيش', 'Haras El Hodoud': 'حرس الحدود', 'Al Mokawloon': 'المقاولون العرب', 'Al-Mokawloon al-Arab': 'المقاولون العرب', 'Abou Qir Fertilizers': 'أبو قير للأسمدة', 'El Qanah': 'القناة', ZED: 'زد', Pharco: 'فاركو', 'Wadi Degla': 'وادي دجلة', 'Kahraba Ismailia': 'كهرباء الإسماعيلية', Egypt: 'مصر',
  Liverpool: 'ليفربول', 'Manchester City': 'مانشستر سيتي', 'Manchester United': 'مانشستر يونايتد', Arsenal: 'أرسنال', Chelsea: 'تشيلسي', Tottenham: 'توتنهام', 'Tottenham Hotspur': 'توتنهام', Newcastle: 'نيوكاسل', 'Aston Villa': 'أستون فيلا', Everton: 'إيفرتون', 'West Ham United': 'وست هام',
  'Real Madrid': 'ريال مدريد', Barcelona: 'برشلونة', 'Atlético Madrid': 'أتلتيكو مدريد', 'Atletico Madrid': 'أتلتيكو مدريد', Sevilla: 'إشبيلية', Valencia: 'فالنسيا', 'Bayern Munich': 'بايرن ميونخ', 'Borussia Dortmund': 'دورتموند', 'Paris SG': 'باريس سان جيرمان', 'Paris Saint-Germain': 'باريس سان جيرمان',
  Juventus: 'يوفنتوس', 'AC Milan': 'ميلان', 'Inter Milan': 'إنتر ميلان', Inter: 'إنتر ميلان', Napoli: 'نابولي', Roma: 'روما', 'Al-Hilal': 'الهلال', 'Al Hilal': 'الهلال', 'Al-Nassr': 'النصر', 'Al Nassr': 'النصر', 'Al-Ittihad': 'اتحاد جدة', 'Al Ahli': 'أهلي جدة', 'Raja Casablanca': 'الرجاء المغربي', 'Wydad Casablanca': 'الوداد المغربي', 'Espérance de Tunis': 'الترجي التونسي', 'Mamelodi Sundowns': 'صن داونز',
}
const CUPS = { 'CAF Champions League': 'دوري أبطال أفريقيا', 'CAF Confederation Cup': 'كأس الكونفدرالية', 'Egypt Cup': 'كأس مصر', 'Egyptian Cup': 'كأس مصر', 'FA Cup': 'كأس الاتحاد الإنجليزي', 'EFL Cup': 'كأس الرابطة', 'Copa del Rey': 'كأس ملك إسبانيا', 'Club Friendlies': 'ماتش ودي' }
const HOLIDAYS = {
  'Sham El-Nessim': 'شم النسيم', 'Easter Monday': 'شم النسيم', 'Islamic New Year': 'رأس السنة الهجرية', 'Eid al-Fitr': 'عيد الفطر', 'Eid al-Adha': 'عيد الأضحى', 'Arafat Day': 'وقفة عرفات', "Prophet's Birthday": 'المولد النبوي', 'Prophet Muhammad\'s Birthday': 'المولد النبوي', Mawlid: 'المولد النبوي',
  'Revolution Day': 'عيد ثورة 23 يوليو', 'June 30 Revolution': 'ثورة 30 يونيو', 'June 30 Uprising': 'ثورة 30 يونيو', 'Armed Forces Day': 'عيد القوات المسلحة', 'Labour Day': 'عيد العمال', 'Sinai Liberation Day': 'عيد تحرير سيناء', 'Christmas Day (Orthodox)': 'عيد الميلاد المجيد',
}

/** What a results page of YouTube lists first: the address and the name of the video. */
export function firstVideo(html) {
  const found = /"videoRenderer":\{"videoId":"([\w-]{11})"/.exec(html)
  if (!found) return null
  const title = /"title":\{"runs":\[\{"text":("(?:[^"\\]|\\.)*")/.exec(html.slice(found.index, found.index + 9000))?.[1]
  let name = ''
  try {
    name = JSON.parse(title ?? '""')
  } catch {}
  return { url: `https://www.youtube.com/watch?v=${found[1]}`, title: name.replace(/\s+/g, ' ').trim().slice(0, 120) }
}
