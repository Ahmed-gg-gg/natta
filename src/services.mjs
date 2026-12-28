// Every service whose key Natta can use. All of them have a free plan that needs no payment card, and the
// plan was looked up at the service itself before it came onto this list. Services that take money or a
// card are left out on purpose, however good they are.
//
// The same list feeds the page of the app, the private page on the person's own server and the guide.
export const SERVICES = Object.freeze({
  google: { name: 'جوجل', full: 'Google AI Studio', does: 'think', free: 'مجاني كل يوم', about: 'الأحسن: بيشوف الشاشة وبيسمع.', how: 'ادخل بحساب جوجل، دوس Create API key، وانسخه.', starts: 'المفتاح بيبدأ بـ AIza', page: 'https://aistudio.google.com/apikey' },
  groq: { name: 'جروك', full: 'Groq', does: 'think', free: 'مجاني · 100 في اليوم', about: 'أسرع واحد في الرد والسمع.', how: 'ادخل بحساب جوجل، دوس Create API Key، وانسخه.', starts: 'المفتاح بيبدأ بـ gsk_', page: 'https://console.groq.com/keys' },
  deepgram: { name: 'ديب جرام', full: 'Deepgram', does: 'hear', free: 'رصيد هدية كبير', about: 'بيسمع مصري. مهم للإملاء في الوورد.', how: 'اعمل حساب، هيديك 200 دولار هدية من غير بطاقة. دوس Create a New API Key، وانسخه.', starts: 'المفتاح 40 حرف ورقم', page: 'https://console.deepgram.com/' },
  tavily: { name: 'تافيلي', full: 'Tavily', does: 'search', free: 'مجاني · 1000 في الشهر', about: 'بيخلي البحث في النت أسرع.', how: 'ادخل بحساب جوجل أو جيت هاب، والمفتاح هتلاقيه قدامك في أول صفحة. انسخه.', starts: 'المفتاح بيبدأ بـ tvly-', page: 'https://app.tavily.com/' },
  nvidia: { name: 'إنفيديا', full: 'NVIDIA', does: 'think', free: 'مجاني · 40 في الدقيقة', about: 'قوي وبيشوف الشاشة.', how: 'اعمل حساب وأكّد رقم موبايلك مرة واحدة، دوس Generate API Key، وانسخه.', starts: 'المفتاح بيبدأ بـ nvapi-', page: 'https://build.nvidia.com/settings/api-keys' },
  mistral: { name: 'ميسترال', full: 'Mistral', does: 'think', free: 'مجاني كل شهر', about: 'قوي وبيشوف الشاشة.', how: 'اعمل حساب واختار الخطة المجانية Free من غير بطاقة، دوس Create new key، وانسخه.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://console.mistral.ai/api-keys' },
  openrouter: { name: 'أوبن راوتر', full: 'OpenRouter', does: 'think', free: 'مجاني · 50 في اليوم', about: 'بيختار النموذج المناسب لوحده.', how: 'اعمل حساب، دوس Create Key، وانسخه. متشحنش رصيد، النماذج المجانية بتشتغل من غيره.', starts: 'المفتاح بيبدأ بـ sk-or-', page: 'https://openrouter.ai/settings/keys' },
  zai: { name: 'زد إيه آي', full: 'Z.ai', does: 'think', free: 'مجاني', about: 'نماذج GLM Flash، وبيشوف الشاشة.', how: 'ادخل بحساب جوجل، دوس Create a new API key من نوع Standard، وانسخه. متشحنش رصيد.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://z.ai/manage-apikey/apikey-list' },
  requesty: { name: 'ريكويستي', full: 'Requesty', does: 'think', free: 'مجاني · 200 في اليوم', about: 'نماذج مجانية متجمعة في مكان واحد.', how: 'اعمل حساب من غير بطاقة، ادخل على API Keys، دوس Create key، وانسخه.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://app.requesty.ai/sign-up' },
  elevenlabs: { name: 'إيليفن لابس', full: 'ElevenLabs', does: 'hear', free: 'مجاني كل شهر', about: 'بيسمع عربي كويس.', how: 'اعمل حساب، ومن القايمة افتح API Keys، دوس Create، واقفل Restrict Key، وانسخه.', starts: 'المفتاح بيبدأ بـ sk_', page: 'https://elevenlabs.io/app' },
  ollama: { name: 'أولاما', full: 'Ollama', does: 'think', free: 'مجاني بحد', about: 'نماذج كبيرة من غير ما تنزّل حاجة.', how: 'اعمل حساب، دوس Add API key، وانسخه.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://ollama.com/settings/keys' },
  cohere: { name: 'كوهير', full: 'Cohere', does: 'think', free: 'مجاني · 1000 في الشهر', about: 'كويس في العربي.', how: 'اعمل حساب، وانسخ المفتاح اللي تحت Trial keys، مش Production.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://dashboard.cohere.com/api-keys' },
  agnes: { name: 'أجنس', full: 'Agnes AI', does: 'think', free: 'مجاني · 30 في الدقيقة', about: 'سريع وبيشوف الشاشة.', how: 'اعمل حساب، دوس Create، وانسخ المفتاح.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://platform.agnes-ai.com/settings/apiKeys' },
  fanar: { name: 'فنار', full: 'Fanar', does: 'think', free: 'مجاني بموافقة', about: 'عربي من قطر: بيرد وبيسمع.', how: 'املا الطلب، ولما يوافقوا هيبعتولك المفتاح على الإيميل.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://api.fanar.qa/request' },
  orcarouter: { name: 'أوركا راوتر', full: 'OrcaRouter', does: 'think', free: 'فيه نماذج مجانية', about: 'بوابة لنماذج كتير.', how: 'اعمل حساب واربطه بجيت هاب، وبعدها اعمل مفتاح وانسخه. النماذج المجانية بتفتح لحسابات جيت هاب اللي ليها فترة.', starts: 'انسخ المفتاح كامل زي ما هو', page: 'https://www.orcarouter.ai/ar/offers' },
})
/** Keys of one service that take turns. */
export const MOST_KEYS = 3
