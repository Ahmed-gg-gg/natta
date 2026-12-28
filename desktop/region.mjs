// Where the person lives decides which shops, which money and which weather an answer is about.
// The clock of the computer says it better than its language: many Egyptians use Windows in English.

const amazon = (domain, name, language) => ({ host: `www.amazon.${domain}`, name, url: (q, max) => `https://www.amazon.${domain}/s?k=${q}${language ? '&language=' + language : ''}${max ? '&high-price=' + max : ''}` })
const EGYPT = {
  code: 'EG', country: 'Egypt', arabic: 'مصر', currency: 'EGP', money: 'جنيه', city: 'Cairo', cityArabic: 'القاهرة', at: [30.04, 31.24],
  shops: [
    amazon('eg', 'أمازون', 'ar_AE'),
    { host: 'www.jumia.com.eg', name: 'جوميا', url: (q, max) => `https://www.jumia.com.eg/ar/catalog/?q=${q}${max ? '&price=0-' + max : ''}` },
    { host: 'www.noon.com', name: 'نون', url: (q, max) => `https://www.noon.com/egypt-ar/search/?q=${q}${max ? '&f[price][max]=' + max : ''}` },
  ],
}
const REGIONS = {
  EG: EGYPT,
  SA: { code: 'SA', country: 'Saudi Arabia', arabic: 'السعودية', currency: 'SAR', money: 'ريال', city: 'Riyadh', cityArabic: 'الرياض', at: [24.71, 46.68], shops: [amazon('sa', 'أمازون', 'ar_AE'), { host: 'www.noon.com', name: 'نون', url: (q) => `https://www.noon.com/saudi-ar/search/?q=${q}` }, { host: 'www.jarir.com', name: 'جرير', url: (q) => `https://www.jarir.com/sa-ar/catalogsearch/result?search=${q}` }] },
  AE: { code: 'AE', country: 'United Arab Emirates', arabic: 'الإمارات', currency: 'AED', money: 'درهم', city: 'Dubai', cityArabic: 'دبي', at: [25.2, 55.27], shops: [amazon('ae', 'أمازون', 'ar_AE'), { host: 'www.noon.com', name: 'نون', url: (q) => `https://www.noon.com/uae-ar/search/?q=${q}` }] },
  KW: { code: 'KW', country: 'Kuwait', arabic: 'الكويت', currency: 'KWD', money: 'دينار', city: 'Kuwait City', cityArabic: 'الكويت', at: [29.38, 47.99], shops: [amazon('ae', 'أمازون', 'ar_AE')] },
  JO: { code: 'JO', country: 'Jordan', arabic: 'الأردن', currency: 'JOD', money: 'دينار', city: 'Amman', cityArabic: 'عمّان', at: [31.95, 35.93], shops: [amazon('com', 'أمازون')] },
  DE: { code: 'DE', country: 'Germany', arabic: 'ألمانيا', currency: 'EUR', money: 'يورو', city: 'Berlin', cityArabic: 'برلين', at: [52.52, 13.4], shops: [amazon('de', 'أمازون')] },
  GB: { code: 'GB', country: 'United Kingdom', arabic: 'بريطانيا', currency: 'GBP', money: 'إسترليني', city: 'London', cityArabic: 'لندن', at: [51.5, -0.12], shops: [amazon('co.uk', 'أمازون')] },
  US: { code: 'US', country: 'United States', arabic: 'أمريكا', currency: 'USD', money: 'دولار', city: 'New York', cityArabic: 'نيويورك', at: [40.71, -74], shops: [amazon('com', 'أمازون'), { host: 'www.bestbuy.com', name: 'Best Buy', url: (q) => `https://www.bestbuy.com/site/searchpage.jsp?st=${q}` }] },
}
const ZONES = {
  'Africa/Cairo': 'EG', 'Asia/Riyadh': 'SA', 'Asia/Dubai': 'AE', 'Asia/Muscat': 'AE', 'Asia/Kuwait': 'KW', 'Asia/Qatar': 'AE', 'Asia/Bahrain': 'SA', 'Asia/Amman': 'JO',
  'Europe/Berlin': 'DE', 'Europe/London': 'GB', 'America/New_York': 'US', 'America/Chicago': 'US', 'America/Los_Angeles': 'US',
}

export function regionOf({ zone = Intl.DateTimeFormat().resolvedOptions().timeZone } = {}) {
  // Natta is an Egyptian. A computer that says nothing useful about its place is probably at home.
  return { ...(REGIONS[ZONES[zone]] ?? EGYPT), zone }
}

/** "Monday 28 December 2026, 15:50" for a model, which otherwise lives in the year it was trained. */
export function nowText(region, date = new Date()) {
  const options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: region.zone }).format(date)
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(date)
  }
}
