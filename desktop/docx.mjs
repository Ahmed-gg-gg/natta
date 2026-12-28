// A plain Word document out of a text. "اكتبي خطاب في الوورد" ends in a saved file, however long Word takes
// to start and whatever its first page looks like.
import { crc32, deflateRawSync } from 'node:zlib'
import { hasArabic } from '../src/arabic.mjs'

/** @param {[string, string][]} files */
export function zip(files) {
  const parts = []
  const list = []
  let at = 0
  for (const [name, content] of files) {
    const data = Buffer.from(content, 'utf8')
    const packed = deflateRawSync(data)
    const path = Buffer.from(name)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x0800, 6)
    head.writeUInt16LE(8, 8)
    head.writeUInt16LE(0x5a21, 12) // 1 January 2025. Word does not look at it.
    head.writeUInt32LE(crc32(data), 14)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(path.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    head.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(at, 42)
    parts.push(head, path, packed)
    list.push(entry, path)
    at += 30 + path.length + packed.length
  }
  const size = list.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, ...list, end])
}

export const escape = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
/** @param {{right?: boolean}} options `right` makes an empty page ready for Arabic */
export function wordDocument(text, { right: toRight = false } = {}) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n')
  const paragraph = (line) => {
    const right = toRight || hasArabic(line) || (!line.trim() && hasArabic(text))
    return `<w:p><w:pPr>${right ? '<w:bidi/>' : ''}<w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr>${line.trim() ? `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="26"/><w:szCs w:val="28"/>${right ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${escape(line)}</w:t></w:r>` : ''}</w:p>`
  }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${head}<w:document xmlns:w="${W}"><w:body>${lines.map(paragraph).join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ])
}

/** A file name out of the first line that says something. */
export const documentName = (text) => (String(text).split('\n').map((line) => line.replace(/[<>:"/\\|?*\u0000-\u001f.،:!؟]+/g, ' ').replace(/\s+/g, ' ').trim()).find((line) => line.length > 2) ?? 'مستند').slice(0, 45).trim() || 'مستند'
