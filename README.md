<div dir="rtl">

# نطّة (Natta)

**قول «يا نطة» واللي انت عايزه، وهي تعمله على الكمبيوتر.** بالعربي وبالمصري.

![شريط نطّة فوق في نص الشاشة ونافذة المفاتيح](docs/images/first-start.jpg)

## شكلها

شريط أسود صغير فوق في نص الشاشة، موجود من أول ما الجهاز يفتح. حوافه بتنوّر أزرق مع صوتك، وبيكتبلك هي بتعمل إيه في كلمتين.

- **قول «يا نطة»** في أي وقت، من غير ما تدوس على حاجة. المايك مفتوح طول اليوم.
- **دوس على الشريط** يفتحلك خانة صغيرة تكتب فيها. عمره ما بيفتح التطبيق.
- **التطبيق نفسه** بيفتح في حالتين بس: لو كتبت اسمه في قايمة ابدأ (Natta أو نطة)، أو قلت «يا نطة افتحي التطبيق» أو «افتحي إعداداتك».
- بتختفي لوحدها وقت الألعاب والأفلام، وترجع أول ما تناديها.

## التركيب على ويندوز

1. نزّل ‎`Natta-2.1.0-windows-x64.exe`‎ من [صفحة Releases](../../releases/latest) وشغّله. لو عندك نسخة قديمة هيشيلها ويحط مكانها، ومفاتيحك بتفضل.
2. ويندوز هيقول إن الناشر غير معروف، لأن الملف مش موقّع بشهادة مدفوعة. دوس **More info** وبعدين **Run anyway**.
3. الشريط هيظهر فوق على طول. فتح البرامج والمواقع والصوت وقفل الجهاز شغالين من غير أي مفتاح.
4. عشان تعمل أي حاجة تانية، حط مفتاح **جوجل** (مجاني كل يوم). وكل ما تضيف أكتر تبقى أسرع وأقوى: **NVIDIA** و**Groq** و**أوبن راوتر** و**أوركا راوتر** فيهم مجاني، و**ديب سيك** رخيص. **[شرح المفاتيح](docs/api-keys.md)**.

**التحديث بعد كده من جوه نطّة:** الإعدادات، «دوّر على جديد»، وبعدها «حدّث دلوقتي».

لينكس (جلسة X11): `sudo apt install ./natta_2.1.0_amd64.deb`. ماك: لسه مفيش ملف جاهز.

## النموذج بيتحدد لوحده

مفيش قايمة نماذج ولا أسماء تختار منها. نطّة بتسأل أحسن نموذج متاح، ولو اتأخر كام ثانية بتسأل اللي بعده معاه في نفس الوقت، وأول رد كويس هو اللي يكسب. لو واحد زحمة أو رصيده خلص، التاني بيرد مكانه.

## بتعمل إيه من غير ما تلمس الماوس

- **تقارن وتقولك الأفضل:** «دوري على سماعة بلوتوث بحدود ألف جنيه». بتلف على أمازون وجوميا ونون ومحلات مصر والمراجعات، وتطلع لك كارت فيه أحسن واحدة بسعرها وتقييمها وليه، وتلاتة غيرها، وتفتح لك صفحاتهم.
- **ترد على طول:** «الدولار بكام»، «جرام الدهب عيار 21»، «الجو عامل إيه بكرة في إسكندرية»، «المغرب امتى»، «15 في المية من 3400 كام».
- **تشغّل:** «شغلي سورة البقرة بصوت المنشاوي»، «سمعيني أغنية …».
- **تكتب:** «افتحي الوورد واكتبي طلب إجازة يومين» (بتعمل ملف محفوظ)، «اكتبي لي رد على الإيميل ده».
- **تفكّرك:** «فكريني بعد نص ساعة أطفي الفرن»، «صحيني الساعة 7 الصبح».
- **تلاقي ملفاتك وتثبّت برامج:** «افتحي ملف السيرة الذاتية»، «هاتي آخر ملف نزلته»، «نزّليلي VLC».
- **تفهم اللي قدامك:** «لخصي الصفحة دي»، «إيه الرسالة اللي طالعة دي».

## جرّب تقول

- «يا نطة افتحي جوجل ودوري على سماعة بلوتوث، ولو لقيتيها اكتبي اسمها وسعرها في ملف، وبعد كده اقفلي الجهاز»
- «يا نطة اعملي ريستارت وبعدين افتحي يوتيوب» (بتكمّل بعد ما الجهاز يفتح)
- «يا نطة اقفلي الجهاز بعد نص ساعة» · «خلي الصوت على تلاتين» · «صوري الشاشة»
- «يا نطة افتحي الواتساب» (أي برنامج في قايمة ابدأ أو أيقونة على سطح المكتب) · «اقفلي كروم وافتحي إيدج»
- «يا نطة اقفلي كروم» · «صغري النافذة» · «اقفلي التاب»
- «يا نطة حددي الكل وانسخي» · «الصقي» · «دوسي إنتر» · «ارجعي لورا» · «كبري الخط»
- وهي شغالة: «يا نطة لما تخلصي افتحي الإيميل»

**عشان توقفها:** قول «وقفي»، أو دوس Esc.

**لو حاجة مشتغلتش:** من الإعدادات دوس **انسخ تقرير المشكلة** والصقه في [Issue جديد](../../issues/new). مفيهوش مفاتيحك ولا طلباتك.

## المايك والخصوصية

- الكلام بيتفهم على جهازك. اللي بيتقال في الأوضة مش بيتسجل ومش بيتبعت لحد.
- **بعد ما تناديها بس**، تسجيل الجملة دي ممكن يتبعت لجوجل أو أوبن راوتر أو Groq (لو حاطط مفتاحهم) عشان تتفهم صح. تقدر تقفل ده من صفحة «المايك».
- عشان تنفّذ طلب محتاج نموذج، بتبعت صورة الشاشة ونص الطلب للخدمة اللي حاطط مفتاحها. اقفل أي حاجة خاصة قبلها. الأوامر اللي بتتعمل من غير مفتاح مش بتبعت حاجة.
- لما تدوّر أو تقارن، كلام البحث بس بيروح لمحركات البحث والمحلات، من متصفح مخفي مالوش علاقة بحساباتك. أسعار مصر من [أرخص فين](https://arkhasfeen.com)، والدولار والدهب من [دليلك](https://getdaleelak.com)، والجو من [Open-Meteo](https://open-meteo.com)، والصلاة من [AlAdhan](https://aladhan.com).
- **اللي بتطلبه بيتعمل على طول.** بتسألك «متأكد؟» بس في الدفع، والمسح النهائي، وتثبيت البرامج، وكلمات السر، وترد عليها بصوتك: «متأكد» أو «لأ». قفل الجهاز والريستارت بيبدأوا على طول، وقدامك 3 ثواني لو غيّرت رأيك. وتقدر تخليها تسأل قبل كل خطوة من الإعدادات.
- المفاتيح متشفرة على جهازك بتشفير ويندوز.

## اللي لازم تعرفه

- نطّة بتبعت صور متتالية من الشاشة، مش فيديو. سرعتها ودقتها في الحاجات المعقدة بتعتمد على النموذج اللي بيرد.
- السمع اتقاس بأصوات متولّدة بالكمبيوتر، مش ناس حقيقيين. [الأرقام](docs/arabic-speech.md).
- نطّة مشروع مستقل، ومالهاش علاقة بـ OpenAI ولا بجوجل ولا بفريق Open Skydive.

## للمطورين

</div>

```sh
npm ci --ignore-scripts && node node_modules/electron/install.js
node tools/fetch-ears.mjs   # the Arabic recognizer, 142 MB, checked by SHA-256
npm start
npm test
```

| Check | Command |
| --- | --- |
| Uses the real app like a person: first start, open microphone, three services that hang or refuse, mouse, tasks, restart | `DISPLAY=:77 NATTA_PRIVATE_DISPLAY=:77 node tools/check-natta.mjs` |
| Updates an installed Natta by its own button (Windows, on a machine that may be changed) | `node tools/check-update.mjs published.exe new.exe` |
| Pictures of every state of the interface | `node tools/natta-gallery.mjs folder` |
| Windows installer (built on Linux with NSIS) | `node tools/build-installers.mjs win32-x64 electron.zip` |

Where things are: the island and the app window in [`ui/natta`](ui/natta), what surrounds the task engine in
[`desktop/natta-shell.mjs`](desktop/natta-shell.mjs), choosing models in [`desktop/brain.mjs`](desktop/brain.mjs), listening in
[`desktop/ears.mjs`](desktop/ears.mjs) and [`src/listener.mjs`](src/listener.mjs), Arabic commands in [`src/arabic.mjs`](src/arabic.mjs) and
[`src/system-commands.mjs`](src/system-commands.mjs).

Natta is built on [Open Skydive v0.6.6](https://github.com/Valen-Team/open-skydive). Its original panel still starts with
`SKYDIVE_SHELL=panel npm start`, and the guides for [setup](docs/getting-started.md), [MCP](docs/mcp.md), [packaging](docs/packaging.md) and
[testing](docs/testing.md) describe that panel.

License: [Apache-2.0](LICENSE). Changes and credits: [NOTICE](NOTICE). The speech model in the installers is Powered by Moonshine AI and has
[its own license](https://github.com/moonshine-ai/moonshine/blob/main/LICENSE): free for personal use, registration needed for commercial use.
