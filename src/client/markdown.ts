/**
 * Tiny dependency-free markdown parser for the bundled guide articles and the
 * sidebar reader. Supports headings, paragraphs, ordered/unordered lists,
 * fenced code, quotes, simple tables, and inline `code` / **bold** spans.
 * Pure (no React, no DOM) so it can be unit-tested directly.
 */

export type InlineSpan =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'code'; text: string }

export type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'quote'; text: string }
  | { type: 'table'; header: string[]; rows: string[][] }
  | { type: 'hr' }

export function parseInline(text: string): InlineSpan[] {
  const out: InlineSpan[] = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) })
    const token = match[0]
    if (token.startsWith('`')) out.push({ type: 'code', text: token.slice(1, -1) })
    else out.push({ type: 'bold', text: token.slice(2, -2) })
    last = at + token.length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  if (out.length === 0) out.push({ type: 'text', text })
  return out
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map(cell => cell.trim())
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
}

export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()
    if (trimmed === '') {
      i += 1
      continue
    }
    const fence = /^```\s*([\w-]*)\s*$/.exec(trimmed)
    if (fence !== null) {
      const language = fence[1] ?? ''
      const body: string[] = []
      i += 1
      while (i < lines.length && !/^```/.test((lines[i] ?? '').trim())) {
        body.push(lines[i] ?? '')
        i += 1
      }
      i += 1
      blocks.push({ type: 'code', language, code: body.join('\n') })
      continue
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (heading !== null) {
      blocks.push({ type: 'heading', level: (heading[1] ?? '#').length, text: (heading[2] ?? '').trim() })
      i += 1
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }
    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const header = splitTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(splitTableRow(lines[i] ?? ''))
        i += 1
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }
    if (trimmed.startsWith('>')) {
      const quote: string[] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quote.push((lines[i] ?? '').trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push({ type: 'quote', text: quote.join(' ') })
      continue
    }
    const unordered = /^\s*[-*+]\s+(.+)$/
    const ordered = /^\s*\d+[.)]\s+(.+)$/
    if (unordered.test(line) || ordered.test(line)) {
      const isOrdered = ordered.test(line)
      const items: string[] = []
      while (i < lines.length) {
        const current = lines[i] ?? ''
        if (current.trim() === '') break
        const match = isOrdered ? ordered.exec(current) : unordered.exec(current)
        if (match === null) break
        items.push((match[1] ?? '').trim())
        i += 1
      }
      blocks.push({ type: 'list', ordered: isOrdered, items })
      continue
    }
    const paragraph: string[] = [trimmed]
    i += 1
    while (i < lines.length) {
      const next = (lines[i] ?? '').trim()
      if (next === '' || /^(#{1,6}\s|```|>|\s*[-*+]\s|\s*\d+[.)]\s|\|)/.test(next)) break
      paragraph.push(next)
      i += 1
    }
    blocks.push({ type: 'paragraph', text: paragraph.join(' ') })
  }
  return blocks
}

/** Split a markdown heading/paragraph into plain text (used for compact cards). */
export function stripMarkdown(markdown: string): string {
  return parseMarkdown(markdown)
    .map(block => {
      if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'quote') return block.text
      if (block.type === 'list') return block.items.join('；')
      if (block.type === 'code') return block.code
      if (block.type === 'table') return [...block.header, ...block.rows.flat()].join(' ')
      return ''
    })
    .filter(Boolean)
    .join('\n')
}