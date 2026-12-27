import { arEG } from './ar-eg.mjs'

// Some copy arrives already formatted, such as "Step 3" or "Display 2", so a key with
// {placeholders} also matches the finished sentence. Longer keys win over shorter ones.
export function dictionaryTranslator(dictionary) {
  let patterns
  const compile = () =>
    Object.keys(dictionary)
      .filter((key) => /(?<!\{)\{\w+\}(?!\})/.test(key))
      .sort((a, b) => b.length - a.length)
      .map((key) => {
        const source = key
          .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
          .replace(/\{(\w+)\}/g, (_, name) => (name === 'n' ? '(?<n>\\d+)' : `(?<${name}>.*?)`))
        return [new RegExp('^' + source + '$', 's'), dictionary[key]]
      })
  return function translate(english) {
    if (Object.hasOwn(dictionary, english)) return dictionary[english]
    for (const [pattern, translation] of (patterns ??= compile())) {
      const values = pattern.exec(english)?.groups
      if (values) return translation.replace(/\{(\w+)\}/g, (_, name) => (name === 'label' ? translate(values.label) : values[name]))
    }
    return english
  }
}

// For panels that take their locale as an argument instead of reading ui/language.mjs.
export const arabicCopy = dictionaryTranslator(arEG)
export const isArabic = (locale) => String(locale ?? '').toLowerCase().startsWith('ar')
