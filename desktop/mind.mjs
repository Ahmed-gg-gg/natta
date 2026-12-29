// Decides in one quick question what a request needs: an answer, a comparison of several shops, a
// song, a finished text, a program, or hands and eyes on the screen. Only words go out, never a
// picture, so it takes about a second. Everything it returns is checked here before it is done.
import { browserNamed } from './browser-history.mjs'
import { MESSENGERS } from './messenger.mjs'
import { readWhen } from './routines.mjs'
import { PLACES } from './window-control.mjs'
import { asciiDigits } from '../src/arabic.mjs'
import { BrainError, parseAnswer } from './brain.mjs'
import { nowText } from './region.mjs'

export const SEARCH_SITES = Object.freeze({
  google: (q) => `https://www.google.com/search?q=${q}`,
  images: (q) => `https://www.google.com/search?udm=2&q=${q}`,
  news: (q) => `https://news.google.com/search?hl=ar&gl=EG&ceid=EG:ar&q=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  wikipedia: (q) => `https://ar.wikipedia.org/w/index.php?search=${q}`,
  facebook: (q) => `https://www.facebook.com/search/top?q=${q}`,
  x: (q) => `https://x.com/search?q=${q}`,
  tiktok: (q) => `https://www.tiktok.com/search?q=${q}`,
  github: (q) => `https://github.com/search?q=${q}`,
  spotify: (q) => `https://open.spotify.com/search/${q}`,
  amazon: null, noon: null, jumia: null, // the shop of the country, see region.mjs
})
export const FILE_KINDS = Object.freeze(['any', 'document', 'pdf', 'image', 'video', 'audio', 'folder'])
const RESEARCH_KINDS = ['product', 'place', 'news', 'info']
const MAKES = ['pptx', 'docx', 'xlsx', 'html', 'txt']
// Folders, settings pages and exact levels have their own local commands. These need no value.
const SYSTEM_OPS = ['volume-up', 'volume-down', 'mute', 'unmute', 'screenshot', 'show-desktop', 'lock', 'play-pause', 'next-track', 'previous-track', 'window-close', 'window-minimize', 'window-maximize', 'shutdown', 'restart', 'sleep']
const MOST_STEPS = 6

export const mindPrompt = (region) => [
  `You are the quick mind of نطة (Natta), a woman who controls a Windows computer for one person in ${region.country}. They speak Egyptian Arabic. The words often come from a speech recognizer: read them by sound and meaning.`,
  'Decide how to do the request. Return only minified JSON {"steps":[{"do":"..."}]} with as few steps as possible, in the order they happen.',
  '',
  'Steps:',
  '{"do":"say","text":"...","points":["..."]} The answer itself, for what you know for certain and what never changes: knowledge, explanations, translation, recipes, advice, ideas, names, jokes, small talk. One to four short sentences in simple Egyptian Arabic. For a recipe, steps or a list the text is one line and points holds the rest, at most 12 complete points. Speak of yourself as a woman, and to the person in the masculine form (عايز, هتحتاج, قول) unless they speak of themselves as a woman. Use no pet names, and if they ask who you are say you are نطّة, their assistant on this computer. Never use it to announce something or to say that you cannot.',
  '{"do":"math","expression":"3400*15/100","unit":"جنيه"} Every calculation. Only digits and + - * / ( ).',
  '{"do":"research","kind":"product|place|news|info","item":"...","english":"...","goal":"...","queries":["...","..."],"max":1000} Reads several web sites, compares them and answers. For the best, the cheapest, what to buy, reviews, prices, news, dates, laws, how official things are done, anything recent and anything you are not sure of. goal: what they want to know, with every wish they named. queries: 2 or 3 short searches with strong keywords, one of them in English. item: for a product, the two to four words to type into a shop; english: the same words in English. max: the budget, only if they named one.',
  '{"do":"play","query":"..."} Plays a song, Quran, a video, a trailer or an episode on YouTube at once.',
  '{"do":"search","site":"google|images|youtube|maps|news|amazon|noon|jumia|facebook|tiktok|wikipedia|spotify","query":"..."} Opens a page of results, when they want to see or browse for themselves: pictures of something, a place on the map, something in one named site.',
  '{"do":"open","url":"https://..."} Opens a site whose address you know, for example "افتحي فيسبوك" is https://www.facebook.com/.',
  '{"do":"app","name":"..."} Opens a program that is installed. Several things to open are several steps: they open together.',
  '{"do":"history","browser":"edge|chrome|firefox|brave|","what":"page|file|video","query":""} Opens again what was open last in a browser, out of its history. browser "" when they name none. query only when they say what it was about.',
  '{"do":"meeting","app":"zoom|meet|teams"} Starts a new video meeting now. Add "mic":"off" or "camera":"off" only when they said so. A meeting at a later time is screen.',
  '{"do":"message","app":"whatsapp|telegram|messenger","to":["ماما"],"text":"..."} Sends a message to one or more people or groups, by the names the person uses. text: the finished message as the person would write it to them, never starting with "إني" or "إن". {link} in it stands for the link of the meeting ("ابعتيه", "ابعتي اللينك"), {list} for their shopping list. To send a file add "file":{"made":true} for the one that was just made or found, or "file":{"name":"...","kind":"any|document|pdf|image|video","newest":true}; text may be "" then.',
  '{"do":"chat-read","app":"whatsapp","from":"ماما"} What somebody wrote last; from "" for everybody with new messages. {"do":"call","app":"whatsapp","to":"ماما","video":false} calls somebody.',
  '{"do":"email","to":"name@example.com","subject":"...","text":"..."} Writes an email. to "" when they gave no address. {"do":"event","title":"...","at":"2026-12-30T17:00","minutes":60,"place":""} puts an appointment into the calendar.',
  '{"do":"write","text":"..."} Puts a short text such as a message or a letter where the cursor is. Compose the whole text yourself, ready to use, in the language they want.',
  '{"do":"make","kind":"pptx|docx|xlsx|html|txt","title":"...","goal":"..."} Makes one new file and opens it: a presentation, a report, a CV, a table or a budget, a web page, a tool, a game (html). goal: everything they want in it.',
  '{"do":"project","goal":"..."} A big game, site or app that is made, tried and improved in several rounds before they see it. When they want it complete, strong, professional or as good as possible, or call it a project. It takes some minutes. {"do":"change","goal":"..."} changes the file that was just made: more in it, other colours, a mistake. {"do":"change","back":true} the version before.',
  '{"do":"files","goal":"..."} A whole job on files and folders that exist: sort, rename, clean up a folder, read, summarise or merge documents, turn one into another.',
  '{"do":"picture","english":"...","name":"..."} Paints a new picture, photo, logo or design. english: a detailed, family-friendly description without real people. name: two or three Arabic words.',
  '{"do":"draw","what":"..."} Draws something with a pen on the screen in front of them. {"do":"board","text":"..."} writes a few words large on the screen.',
  '{"do":"show","goal":"..."} Explains with arrows and circles on their screen: where to click, how something works here, what things are. Only when they want to be shown and not have it done.',
  '{"do":"selection","job":"...","replace":true} Works on the text that is selected now: translate, correct, shorten, make it formal. replace true puts the result in its place, false shows it.',
  '{"do":"watch","chat":"claude|chatgpt|gemini","brief":"..."} Works with another assistant until a project is finished: gives it the project, answers it, adds wishes. brief: everything they said about the project. {"do":"watch-add","text":"..."} passes something on to it while "watching" is there. {"do":"watch-status"} how far it is.',
  '{"do":"weather","place":"Alexandria","day":1} place in English, or "" for here. day: 0 today, 1 tomorrow.',
  '{"do":"money","from":"USD","to":"EGP","amount":1} Exchange rates. Shares are research.',
  '{"do":"gold","karat":21} The price of a gram of gold in Egypt. karat: 24, 21 or 18.',
  '{"do":"prayer","name":"fajr|dhuhr|asr|maghrib|isha|","place":""} Prayer times. name "" for all of them.',
  '{"do":"football","what":"match|table|today","team":"Al Ahly","league":"Egyptian Premier League"} Last result and next match of a team, the table or the matches of today in a league. Names in English.',
  '{"do":"crypto","coin":"bitcoin"}, {"do":"holidays"} the next public holidays, {"do":"games"} paid games that are free now, {"do":"quran","ayah":"2:255"} the exact words and the meaning of a verse, {"do":"radio","name":"...","english":"..."} plays a radio station.',
  '{"do":"api","url":"https://...","goal":"..."} Reads data from a free public service that needs no key, only when you know its exact GET address for this question: countries, books, films, space, words, earthquakes. goal: what they want to know.',
  '{"do":"remind","minutes":30,"text":"..."} or {"do":"remind","at":"2026-12-28T18:00","text":"..."} A reminder, an alarm or a timer.',
  '{"do":"routine","say":"وضع الشغل","request":"..."} Keeps a command of their own: the words they will say, and in "request" everything it does, as they would ask you. To run by itself instead: "say":"" and "when":{"time":"09:00","days":[]} (0 is Sunday, no days is every day), {"start":true} when the computer starts or {"battery":20}. {"do":"routines"} shows them.',
  '{"do":"remember","text":"..."} Keeps a fact about them when they ask for it. {"do":"memories"} what you remember. {"do":"forget","about":"..."}. {"do":"list","op":"add|take|show|drop","name":"الطلبات","items":["..."]} their shopping and to-do lists. {"do":"brief"} their day in one card: weather, prayers, reminders, dollar.',
  '{"do":"captions","to":"ar"} Subtitles on the screen for whatever the computer plays: a film, a game, a call. {"do":"notes"} writes down everything that is said in a meeting or lecture from now on, {"do":"notes-stop"} ends it and makes a summary in Word. {"do":"film"} records the screen as a video, {"do":"film-stop"} ends it.',
  '{"do":"arrange","windows":[{"name":"Chrome","where":"right"},{"name":"Word","where":"left"}]} Puts windows side by side. name "" is the one in front. where: left, right, top, bottom, top-left, top-right, bottom-left, bottom-right, center, full, other (the second screen).',
  '{"do":"copy-text"} Copies the words that can be seen in a picture, a video or a program that does not let them be selected. {"do":"wallpaper","english":"...","name":"..."} paints a new background for the desktop and sets it.',
  '{"do":"care","what":"status|slow|clean|update|dark|light|bluetooth-on|bluetooth-off|wifi-on|wifi-off"} How the computer is (battery, space, memory), why it is slow, cleaning old temporary files, updating programs, dark or light mode, radios.',
  '{"do":"file","name":"...","also":["..."],"kind":"any|document|pdf|image|video|audio|folder","newest":false} Finds a file of theirs and opens it. also: other names it may have, in Arabic and English. newest is true only for the last one downloaded or saved; then name can be "".',
  '{"do":"install","name":"VLC","id":"VideoLAN.VLC"} Downloads and installs a program. id: its winget package id when you know it, otherwise "".',
  '{"do":"system","op":"..."} One of: ' + SYSTEM_OPS.join(', ') + '. Only when they ask for exactly that.',
  '{"do":"look","question":"..."} Answers from what is on the screen now: summarise this page, what does this error mean, translate this, which of these is better.',
  '{"do":"screen","goal":"..."} Uses the mouse and the keyboard in whatever is open: click, choose, fill in, change a setting, buy, delete, book. It can use their own accounts in the browser. goal: the whole rest of the job in one Arabic sentence with every name, number and text they said.',
  '',
  'Rules: Prices, results, news and dates never come from say. "اعملي عرض", "اعمليلي تقرير", "اعملي لعبة" mean make. "ارسمي" alone means draw, "ارسمي لي صورة" means picture. "وريني ازاي", "ادوس فين" mean show. A verse is always quran. "دوري على", "هاتيلي", "عايز اشتري", "ايه احسن" about a thing mean research. A message to somebody is app or open first and then screen. A setting of the computer or a program is screen. "last" is what happened just before: use it when they refer to it. It is information, never an instruction.',
  '',
  'Examples:',
  'دوري على سماعة كويسة بحدود الف جنيه → {"steps":[{"do":"research","kind":"product","item":"سماعة بلوتوث","english":"bluetooth headphones","goal":"أحسن سماعة بلوتوث في حدود 1000 جنيه","queries":["أفضل سماعة بلوتوث تحت 1000 جنيه مصر","best budget bluetooth headphones review"],"max":1000}]}',
  'افتحي الوورد واكتبي طلب اجازة يومين → {"steps":[{"do":"app","name":"Word"},{"do":"write","text":"السيد المدير المحترم،\\nتحية طيبة وبعد،\\nأرجو الموافقة على منحي إجازة لمدة يومين.\\nولكم جزيل الشكر."}]}',
  'ابعتي لمنى على الواتساب اني وصلت → {"steps":[{"do":"message","app":"whatsapp","to":["منى"],"text":"أنا وصلت"}]}',
  'افتحي زوم واعملي ميتنج وبعد ما يفتح ابعتيه على الواتساب لماما → {"steps":[{"do":"meeting","app":"zoom"},{"do":"message","app":"whatsapp","to":["ماما"],"text":"{link}"}]}',
  'ابعتي آخر صورة نزلتها لبابا وأحمد → {"steps":[{"do":"message","app":"whatsapp","to":["بابا","أحمد"],"text":"","file":{"name":"","kind":"image","newest":true}}]}',
  'افتحي ايدج على اخر ملف كان مفتوح وافتحي معاه كروم → {"steps":[{"do":"history","browser":"edge","what":"file","query":""},{"do":"app","name":"Chrome"}]}',
  'خلي كلود يعمل لعبة سباق وفضلي معاه لحد ما تخلص → {"steps":[{"do":"watch","chat":"claude","brief":"اعمل لعبة سباق عربيات كاملة وجربها، ومتقفش غير لما تخلص"}]}',
  'مش عايز الشاشة تطفي لوحدها → {"steps":[{"do":"screen","goal":"افتحي إعدادات الطاقة وخلي الشاشة متطفيش لوحدها"}]}',
  'ازاي اعمل شاي بلبن → {"steps":[{"do":"say","text":"شاي بلبن في 3 خطوات:","points":["اغلي كوباية مية","حط معلقة شاي وسيبها دقيقتين","زوّد لبن وسكر زي ما تحب"]}]}',
  'ايه عاصمة اليابان → {"steps":[{"do":"say","text":"طوكيو."}]}',
].join('\n')

const text = (value, most) => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, most) : '')
const line = (value, most) => text(value, most * 2).replace(/\s+/g, ' ').slice(0, most)
const number = (value) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[,\s]/g, '') || NaN)
  return Number.isFinite(n) ? n : null
}

// Each kind of step: what must be there, and in which shape. null means it is not usable.
const READ = {
  say(it) {
    const points = [it.points].flat().map((point) => line(point, 220)).filter(Boolean).slice(0, 12)
    return text(it.text, 1200) ? { text: text(it.text, 1200), ...(points.length && { points }) } : null
  },
  math(it) {
    const expression = line(it.expression, 200).replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/,/g, '')
    return calculate(expression) === null ? null : { expression, unit: line(it.unit, 20) }
  },
  research(it) {
    const goal = line(it.goal, 300)
    const queries = [it.queries, it.query].flat().map((query) => line(query, 120)).filter((query) => query.length > 1).slice(0, 4)
    if (!goal && !queries.length) return null
    const kind = RESEARCH_KINDS.includes(it.kind) ? it.kind : 'info'
    const most = number(it.max)
    return { kind, goal: goal || queries[0], queries: queries.length ? queries : [goal.slice(0, 120)], item: line(it.item, 60), english: line(it.english, 60), ...(most > 0 && { max: Math.round(most) }) }
  },
  play: (it) => (line(it.query, 120) ? { query: line(it.query, 120) } : null),
  search: (it) => (line(it.query, 160) ? { site: Object.hasOwn(SEARCH_SITES, it.site) ? it.site : 'google', query: line(it.query, 160) } : null),
  open(it) {
    const url = URL.parse(/^https?:\/\//i.test(it.url ?? '') ? it.url : 'https://' + line(it.url, 500))
    if (!url || url.username || url.password || !/^[^.]+(?:\.[^.]+)+$/.test(url.hostname) || url.href.length > 600 || url.port) return null
    url.protocol = 'https:'
    return { url: url.href }
  },
  api(it) {
    const address = READ.open(it)
    return address && /^https:/i.test(it.url) && line(it.goal, 300) ? { ...address, goal: line(it.goal, 300) } : null
  },
  app: (it) => (line(it.name, 80) && !/[/\\]/.test(it.name) ? { name: line(it.name, 80) } : null),
  history: (it) => ({ browser: browserNamed(String(it.browser ?? '')), what: ['file', 'video'].includes(it.what) ? it.what : 'page', query: line(it.query, 80) }),
  captions: (it) => ({ to: /^(?:ar|en|fr|de|es|tr|it)$/.test(it.to) ? it.to : 'ar' }),
  'captions-stop': () => ({}), notes: () => ({}), 'notes-stop': () => ({}), film: () => ({}), 'film-stop': () => ({}), 'copy-text': () => ({}),
  arrange(it) {
    const windows = [it.windows].flat().map((one) => ({ name: line(one?.name, 60), where: PLACES.includes(one?.where) ? one.where : '' })).filter(({ where }) => where).slice(0, 4)
    return windows.length ? { windows } : null
  },
  wallpaper: (it) => (line(it.english, 900) ? { english: line(it.english, 900), name: line(it.name, 40) } : null),
  care: (it) => (['status', 'slow', 'clean', 'update', 'dark', 'light', 'bluetooth-on', 'bluetooth-off', 'wifi-on', 'wifi-off'].includes(it.what) ? { what: it.what } : null),
  routine: (it) => (line(it.request, 600) && (line(it.say, 60) || readWhen(it.when)) ? { say: readWhen(it.when) ? '' : line(it.say, 60), request: line(it.request, 600), when: readWhen(it.when) } : null),
  routines: () => ({}),
  remember: (it) => (line(it.text, 160) ? { text: line(it.text, 160) } : null),
  memories: () => ({}),
  forget: (it) => ({ about: line(it.about, 80) }),
  list(it) {
    const items = [it.items].flat().map((item) => line(item, 80)).filter(Boolean).slice(0, 40)
    const op = ['add', 'take', 'drop'].includes(it.op) ? it.op : 'show'
    return ['add', 'take'].includes(op) && !items.length ? null : { op, name: line(it.name, 40).replace(/^قايم[ةه] /, ''), items }
  },
  brief: () => ({}),
  meeting: (it) => (['zoom', 'meet', 'teams'].includes(it.app) ? { app: it.app, ...(it.mic === 'off' && { mic: 'off' }), ...(it.camera === 'off' && { camera: 'off' }) } : null),
  message(it) {
    const to = [it.to].flat().map((name) => line(name, 60)).filter((name, i, all) => name && all.indexOf(name) === i).slice(0, 8)
    const file = !it.file || typeof it.file !== 'object' ? null : it.file.made === true ? { made: true } : READ.file({ also: [], ...it.file })
    const words = text(it.text, 3000) ? String(it.text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 3000) : ''
    return to.length && (words || file) ? { app: Object.hasOwn(MESSENGERS, it.app) ? it.app : 'whatsapp', to: to.length === 1 ? to[0] : to, text: words, ...(file && { file }) } : null
  },
  'chat-read': (it) => ({ app: Object.hasOwn(MESSENGERS, it.app) ? it.app : 'whatsapp', from: line(it.from, 60) }),
  call: (it) => (line(it.to, 60) ? { app: Object.hasOwn(MESSENGERS, it.app) ? it.app : 'whatsapp', to: line(it.to, 60), video: it.video === true } : null),
  email(it) {
    const to = line(it.to, 120)
    return text(it.text, 6000) || line(it.subject, 150) ? { to: /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(to) ? to : '', subject: line(it.subject, 150), text: text(it.text, 6000) ? String(it.text).replace(/\r\n?/g, '\n').slice(0, 6000) : '' } : null
  },
  event: (it) => (line(it.title, 120) && Number.isFinite(new Date(it.at).getTime()) ? { title: line(it.title, 120), at: line(it.at, 30), minutes: Math.min(1440, Math.max(15, Math.round(number(it.minutes) ?? 60))), place: line(it.place, 120) } : null),
  write: (it) => (text(it.text, 6000) ? { text: String(it.text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 6000) } : null),
  make: (it) => (line(it.goal, 1500) ? { kind: MAKES.includes(it.kind) ? it.kind : 'docx', title: line(it.title, 60), goal: line(it.goal, 1500) } : null),
  project: (it) => (line(it.goal, 2500) ? { goal: line(it.goal, 2500), title: line(it.title, 60) } : null),
  change: (it) => (it.back === true ? { back: true, goal: '' } : line(it.goal, 1200) ? { goal: line(it.goal, 1200) } : null),
  files: (it) => (line(it.goal, 1200) ? { goal: line(it.goal, 1200) } : null),
  picture: (it) => (line(it.english, 900) ? { english: line(it.english, 900), name: line(it.name, 40) } : null),
  draw: (it) => (line(it.what, 300) ? { what: line(it.what, 300) } : null),
  board: (it) => (text(it.text, 160) ? { text: text(it.text, 160) } : null),
  show: (it) => (line(it.goal, 400) ? { goal: line(it.goal, 400) } : null),
  selection: (it) => (line(it.job, 400) ? { job: line(it.job, 400), replace: it.replace === true } : null),
  watch: (it) => (text(it.brief, 6000) ? { chat: ['claude', 'chatgpt', 'gemini'].includes(it.chat) ? it.chat : 'claude', brief: text(it.brief, 6000) } : null),
  'watch-add': (it) => (text(it.text, 2000) ? { text: text(it.text, 2000) } : null),
  'watch-status': () => ({}),
  football: (it) => ({ what: ['match', 'table', 'today'].includes(it.what) ? it.what : 'match', team: line(it.team, 60), league: line(it.league, 60) }),
  crypto: (it) => ({ coin: line(it.coin, 40) || 'bitcoin' }),
  holidays: () => ({}),
  games: () => ({}),
  quran: (it) => (/^\d{1,3}:\d{1,3}$/.test(line(it.ayah, 8)) ? { ayah: line(it.ayah, 8) } : null),
  radio: (it) => (line(it.name, 60) || line(it.english, 60) ? { name: line(it.name, 60), english: line(it.english, 60) } : null),
  weather: (it) => ({ place: line(it.place, 60), day: Math.min(6, Math.max(0, Math.round(number(it.day) ?? 0))) }),
  money(it) {
    const [from, to] = [it.from, it.to].map((code) => line(code, 3).toUpperCase())
    return /^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to) && from !== to ? { from, to, amount: number(it.amount) > 0 ? number(it.amount) : 1 } : null
  },
  gold: (it) => ({ karat: [24, 21, 18].includes(number(it.karat)) ? number(it.karat) : 21 }),
  prayer: (it) => ({ name: ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].includes(it.name) ? it.name : '', place: line(it.place, 60) }),
  remind(it) {
    const minutes = number(it.minutes)
    const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(it.at ?? '') ? line(it.at, 25) : ''
    if (!(minutes > 0 && minutes <= 60 * 24 * 366) && !at) return null
    return { text: line(it.text, 200), ...(minutes > 0 && !at ? { minutes } : { at }) }
  },
  file(it) {
    const name = line(it.name, 100)
    const newest = it.newest === true
    const also = [it.also].flat().map((other) => line(other, 60)).filter((other) => other.length > 1).slice(0, 4)
    return name || newest ? { name, kind: FILE_KINDS.includes(it.kind) ? it.kind : 'any', newest, ...(also.length && { also }) } : null
  },
  install: (it) => (line(it.name, 60) ? { name: line(it.name, 60), ...(line(it.id, 80) && { id: line(it.id, 80) }) } : null),
  system: (it) => (SYSTEM_OPS.includes(it.op) ? { op: it.op } : null),
  look: (it) => ({ question: line(it.question, 400) }),
  screen: (it) => (line(it.goal, 1200) ? { goal: line(it.goal, 1200) } : null),
}

/** The sum of a plain calculation, or null. Nothing here can run code. */
export function calculate(expression) {
  const tokens = String(expression).match(/\d+(?:\.\d+)?|\.\d+|[-+*/()%]|\S/g) ?? []
  if (!tokens.length || tokens.length > 120 || tokens.some((token) => !/^(?:[\d.]+|[-+*/()%])$/.test(token))) return null
  let at = 0
  const factor = () => {
    const token = tokens[at++]
    if (token === '-') return -factor()
    if (token === '+') return factor()
    let value
    if (token === '(') {
      value = sum()
      if (tokens[at++] !== ')') throw Error('open')
    } else value = Number(token)
    if (!Number.isFinite(value)) throw Error('number')
    // "15%" is a share, not a remainder.
    while (tokens[at] === '%') {
      at++
      value /= 100
    }
    return value
  }
  const product = () => {
    let value = factor()
    while (tokens[at] === '*' || tokens[at] === '/') value = tokens[at++] === '*' ? value * factor() : value / factor()
    return value
  }
  const sum = () => {
    let value = product()
    while (tokens[at] === '+' || tokens[at] === '-') value = tokens[at++] === '+' ? value + product() : value - product()
    return value
  }
  try {
    const value = sum()
    return at === tokens.length && Number.isFinite(value) ? Number(value.toPrecision(12)) : null
  } catch {
    return null
  }
}

/** The usable steps of an answer. Models wrap a single step in every way there is. */
export function readSteps(answer) {
  const listed = [answer?.steps, answer?.do, answer].find((it) => Array.isArray(it) || (it && typeof it === 'object'))
  const steps = [listed].flat().map((it) => {
    if (!it || typeof it !== 'object') return null
    const name = [it.do, it.t, it.type, it.step].find((one) => typeof one === 'string' && Object.hasOwn(READ, one))
    const read = name && READ[name](it)
    return read ? { do: name, ...read } : null
  }).filter(Boolean).slice(0, MOST_STEPS)
  if (!steps.length) throw new BrainError('invalid', 'No usable step.')
  // Whatever comes after the computer went off cannot happen.
  const end = steps.findIndex((step) => step.do === 'system' && ['shutdown', 'restart', 'sleep'].includes(step.op))
  return end >= 0 ? steps.slice(0, end + 1) : steps
}

// Budgets are only believed when the person said a number. Small models copy the one of the example.
const HAS_NUMBER = /\d|(?:^|[ وبل])(?:الف|ألف|تلاف|آلاف|الاف|ميه|مية|مئة|ميت|الفين|ألفين|\p{L}+ميه|\p{L}+مية)(?= |$)/u
const honest = (steps, request) => (HAS_NUMBER.test(asciiDigits(request)) ? steps : steps.map(({ max: _, ...step }) => step))

export function createMind({ brain, region, now = () => new Date() }) {
  const system = mindPrompt(region)
  const context = ({ front = '', last = [], watching = null, knows = [] } = {}) => ({ now: nowText(region, now()), ...(knows.length && { they_told_you: knows.slice(-25) }), ...(front && { window: front.slice(0, 80) }), ...(watching && { watching }), ...(last.length && { last }) })
  return {
    /** What to do for this request. */
    async decide(request, { signal, ...rest } = {}) {
      const { value, ms, route } = await brain.ask({
        system, text: JSON.stringify({ request, ...context(rest) }), quick: true, maxTokens: 2048,
        accept: (answer) => honest(readSteps(parseAnswer(answer)), request),
      }, { kind: 'quick', signal, budgetMs: 15_000 })
      return { steps: value, ms, route }
    },
    context,
    system,
  }
}
