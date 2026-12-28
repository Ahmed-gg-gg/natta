// Small answers that public services give without an account: the weather and exchange rates.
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
  return { weather, money, gold, prayer }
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
