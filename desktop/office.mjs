// Presentations and spreadsheets out of plain data, without any Office program: she writes the file, and
// PowerPoint or Excel (or whatever the person has) opens it.
import { hasArabic } from '../src/arabic.mjs'
import { escape, wordDocument, zip } from './docx.mjs'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`
const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`
const LOOKS = {
  blue: ['0B1736', '1C3F8F', '7CC4FF', 'FFFFFF'], green: ['0A2A22', '14604A', '6FF0C0', 'FFFFFF'], warm: ['33140F', '8A3320', 'FFC978', 'FFFFFF'], light: ['F7F9FD', 'E3EBF9', '2F6DF6', '16203A'],
}
const EMU = 12700 // one point

function run(text, { size, color, bold = false }) {
  const right = hasArabic(text)
  return `<a:r><a:rPr lang="${right ? 'ar-EG' : 'en-US'}" sz="${size * 100}"${bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Segoe UI"/><a:cs typeface="Segoe UI"/></a:rPr><a:t>${escape(text)}</a:t></a:r>`
}
const paragraph = (text, { size, color, bold, bullet = '', align = '', after = 0 }) => {
  const right = hasArabic(text)
  return `<a:p><a:pPr${bullet ? ` marL="${28 * EMU}" indent="-${28 * EMU}"${right ? ` marR="0"` : ''}` : ''} algn="${align || (right ? 'r' : 'l')}"${right ? ' rtl="1"' : ''}><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcAft><a:spcPts val="${after * 100}"/></a:spcAft>${bullet ? `<a:buClr><a:srgbClr val="${bullet}"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>` : '<a:buNone/>'}</a:pPr>${text ? run(text, { size, color, bold }) : ''}<a:endParaRPr lang="ar-EG" sz="${size * 100}"/></a:p>`
}
const box = (id, name, kind, [x, y, w, h], anchor, body) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${kind}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`
const bar = (id, [x, y, w, h], color) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Accent"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 50000"/></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const COLORS = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'

/** @param {{title: string, points?: string[], notes?: string}[]} slides the first one is the cover */
export function presentation(slides, { look = 'blue' } = {}) {
  const [dark, deep, accent, ink] = LOOKS[look] ?? LOOKS.blue
  const back = `<p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="${deep}"/></a:gs><a:gs pos="100000"><a:srgbClr val="${dark}"/></a:gs></a:gsLst><a:lin ang="4500000" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>`
  const slide = ({ title = '', points = [] }, cover) => {
    const lines = points.map((point) => String(point).trim()).filter(Boolean).slice(0, 9)
    const right = hasArabic(title + lines.join(''))
    const size = cover ? 22 : lines.join('').length > 520 || lines.length > 6 ? 18 : 22
    const body = lines.length ? lines.map((line) => paragraph(line, { size, color: ink, bullet: cover ? '' : accent, align: cover ? 'ctr' : '', after: 9 })).join('') : paragraph('', { size, color: ink })
    return `${HEAD}<p:sld ${NS}><p:cSld>${back}<p:spTree>${TREE}${bar(9, cover ? [420, 300, 120, 6] : right ? [832, 98, 68, 5] : [60, 98, 68, 5], accent)}${
      box(2, 'Title', ' type="title"', cover ? [80, 170, 800, 120] : [60, 34, 840, 62], cover ? 'b' : 'ctr', paragraph(title, { size: cover ? 44 : 32, color: ink, bold: true, align: cover ? 'ctr' : '' }))}${
      box(3, 'Content', ' idx="1"', cover ? [80, 318, 800, 120] : [60, 122, 840, 370], 't', body)}</p:spTree></p:cSld>${COLORS}</p:sld>`
  }
  const list = slides.slice(0, 60)
  const holders = box(2, 'Title', ' type="title"', [60, 34, 840, 62], 'ctr', paragraph('', { size: 32, color: ink })) + box(3, 'Content', ' idx="1"', [60, 122, 840, 370], 't', paragraph('', { size: 22, color: ink }))
  const style = (size) => `<a:lvl1pPr><a:defRPr sz="${size * 100}"><a:solidFill><a:srgbClr val="${ink}"/></a:solidFill><a:latin typeface="Segoe UI"/><a:cs typeface="Segoe UI"/></a:defRPr></a:lvl1pPr>`
  const scheme = [['dk1', '000000'], ['lt1', 'FFFFFF'], ['dk2', dark], ['lt2', 'E8EEF9'], ['accent1', accent], ['accent2', deep], ['accent3', '6FF0C0'], ['accent4', 'FFC978'], ['accent5', '9A8CFF'], ['accent6', 'FF8F86'], ['hlink', accent], ['folHlink', accent]].map(([name, color]) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`).join('')
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const line = `<a:ln w="9525">${fill}</a:ln>`
  const font = (name) => `<a:${name}><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface="Segoe UI"/></a:${name}>`
  const type = (part, kind) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('/ppt/presentation.xml', 'presentationml.presentation.main')}${type('/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster')}${type('/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout')}${type('/ppt/theme/theme1.xml', 'theme')}${list.map((_, i) => type(`/ppt/slides/slide${i + 1}.xml`, 'presentationml.slide')).join('')}</Types>`],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${list.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${960 * EMU}" cy="${540 * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'theme', 'theme/theme1.xml'], ...list.map((_, i) => [`rId${i + 3}`, 'slide', `slides/slide${i + 1}.xml`])])],
    ['ppt/slideMasters/slideMaster1.xml', `${HEAD}<p:sldMaster ${NS}><p:cSld>${back}<p:spTree>${TREE}${holders}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${style(32)}</p:titleStyle><p:bodyStyle>${style(22)}</p:bodyStyle><p:otherStyle>${style(18)}</p:otherStyle></p:txStyles></p:sldMaster>`],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml', `${HEAD}<p:sldLayout ${NS} type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>${TREE}${holders}</p:spTree></p:cSld>${COLORS}</p:sldLayout>`],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
    ['ppt/theme/theme1.xml', `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Natta"><a:themeElements><a:clrScheme name="Natta">${scheme}</a:clrScheme><a:fontScheme name="Natta">${font('majorFont')}${font('minorFont')}</a:fontScheme><a:fmtScheme name="Natta"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`],
    ...list.flatMap((item, i) => [[`ppt/slides/slide${i + 1}.xml`, slide(item, i === 0 && (item.points ?? []).length < 3)], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']])]]),
  ])
}

const column = (n) => (n >= 26 ? column(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26))
/** @param {(string|number)[][]} rows the first row holds the headings; "=SUM(B2:B9)" is a formula */
export function spreadsheet(rows, { name = 'Sheet1' } = {}) {
  const table = rows.slice(0, 5000).map((row) => [row].flat().slice(0, 60))
  const widths = table[0]?.map((_, i) => Math.min(48, Math.max(10, ...table.slice(0, 200).map((row) => String(row[i] ?? '').length + 3)))) ?? []
  const cell = (value, r, c) => {
    const at = `${column(c)}${r + 1}`
    const style = r ? 1 : 2
    if (typeof value === 'string' && /^=[A-Z0-9(]/i.test(value)) return `<c r="${at}" s="${style}"><f>${escape(value.slice(1))}</f></c>`
    const number = typeof value === 'number' ? value : /^-?\d{1,12}(?:\.\d{1,6})?$/.test(String(value)) && !/^0\d/.test(String(value)) ? Number(value) : null
    if (number !== null && Number.isFinite(number)) return `<c r="${at}" s="${style}"><v>${number}</v></c>`
    return `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(String(value ?? ''))}</t></is></c>`
  }
  const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const right = hasArabic(JSON.stringify(table.slice(0, 5)))
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[['/xl/workbook.xml', 'sheet.main'], ['/xl/worksheets/sheet1.xml', 'worksheet'], ['/xl/styles.xml', 'styles']].map(([part, kind]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${S}" xmlns:r="${REL}"><sheets><sheet name="${escape(name.replace(/[[\]*?:/\\]/g, ' ').slice(0, 31) || 'Sheet1')}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']])],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${S}"><fonts count="2"><font><sz val="12"/><name val="Segoe UI"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F6DF6"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFD5DDEC"/></left><right style="thin"><color rgb="FFD5DDEC"/></right><top style="thin"><color rgb="FFD5DDEC"/></top><bottom style="thin"><color rgb="FFD5DDEC"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="0" fillId="0" borderId="1" applyFont="1" applyBorder="1"/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${S}"><sheetViews><sheetView workbookViewId="0"${right ? ' rightToLeft="1"' : ''}>${table.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${table.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cell(value, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`],
  ])
}

/** "# title", "- point": the outline a model writes is the outline of the slides. */
export function slidesOf(text) {
  const slides = []
  for (const raw of String(text).split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const title = /^#+\s*(.+)$/.exec(line)?.[1]
    if (title || !slides.length) slides.push({ title: (title ?? line).replace(/\*\*/g, ''), points: [] })
    else slides.at(-1).points.push(line.replace(/^(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*/g, ''))
  }
  return slides
}
const rowsOf = (text) => String(text).trim().split('\n').map((line) => (line.includes('\t') ? line.split('\t') : line.match(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)?.map((part) => part.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')).slice(0, line.endsWith(',') ? undefined : -1) ?? [line]).map((part) => part.trim()))

/** The bytes of a file for its ending. Text formats are written as they are. */
export function fileBytes(path, text, options = {}) {
  const kind = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase()
  if (kind === 'docx') return wordDocument(text, options)
  if (kind === 'pptx') return presentation(text.trim() ? slidesOf(text) : [{ title: '', points: [] }], options)
  if (kind === 'xlsx') return spreadsheet(rowsOf(text), options)
  // Excel only believes that a CSV is Arabic when it starts with this mark.
  return Buffer.from((kind === 'csv' ? '\ufeff' : '') + text, 'utf8')
}
