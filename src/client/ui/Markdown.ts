/** Render our markdown subset into React elements using inline styles. */

import * as React from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { parseInline, parseMarkdown } from '../markdown.ts'
import { codeStyle, color, font, radius } from '../styles.ts'

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return parseInline(text).map((span, index) => {
    const key = `${keyPrefix}-${index}`
    if (span.type === 'bold') {
      return React.createElement('strong', { key, style: { fontWeight: 600, color: color.textPrimary } }, span.text)
    }
    if (span.type === 'code') {
      return React.createElement('code', { key, style: { ...codeStyle } as CSSProperties }, span.text)
    }
    return React.createElement(React.Fragment, { key }, span.text)
  })
}

const headingSize: Record<number, number> = { 1: 20, 2: 16, 3: 14, 4: 13, 5: 13, 6: 13 }

export function EraMarkdown(props: { text: string; style?: CSSProperties }): React.ReactElement {
  const blocks = parseMarkdown(props.text)
  return React.createElement('div', {
    style: {
      color: color.textPrimary,
      fontSize: 13,
      lineHeight: 1.7,
      overflowWrap: 'anywhere',
      ...props.style,
    },
  }, ...blocks.map((block, index) => {
    const key = `b-${index}`
    switch (block.type) {
      case 'heading':
        return React.createElement(`h${Math.min(4, Math.max(2, block.level))}`, {
          key,
          style: {
            margin: index === 0 ? '0 0 6px' : '14px 0 6px',
            fontSize: headingSize[Math.min(4, Math.max(1, block.level))] ?? 14,
            lineHeight: 1.4,
            fontWeight: 600,
            color: color.textPrimary,
          },
        }, ...renderInline(block.text, key))
      case 'paragraph':
        return React.createElement('p', { key, style: { margin: '6px 0' } }, ...renderInline(block.text, key))
      case 'list':
        return React.createElement(block.ordered ? 'ol' : 'ul', {
          key,
          style: { margin: '6px 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 },
        }, ...block.items.map((item, itemIndex) => React.createElement('li', { key: `${key}-${itemIndex}` }, ...renderInline(item, `${key}-${itemIndex}`))))
      case 'code':
        return React.createElement('pre', {
          key,
          style: {
            margin: '8px 0',
            padding: 10,
            borderRadius: radius.md,
            background: color.bgLayer2,
            color: color.textPrimary,
            fontFamily: font.mono,
            fontSize: 12,
            lineHeight: 1.55,
            overflowX: 'auto',
            whiteSpace: 'pre',
          },
        }, React.createElement('code', null, block.code))
      case 'quote':
        return React.createElement('blockquote', {
          key,
          style: {
            margin: '8px 0',
            padding: '4px 10px',
            borderLeft: `3px solid ${color.accent}`,
            background: color.bgLayer1,
            color: color.textSecondary,
            borderRadius: `0 ${radius.sm} ${radius.sm} 0`,
          },
        }, ...renderInline(block.text, key))
      case 'table':
        return React.createElement('div', { key, style: { margin: '8px 0', overflowX: 'auto' } },
          React.createElement('table', { style: { borderCollapse: 'collapse', fontSize: 12, minWidth: '100%' } },
            React.createElement('thead', null,
              React.createElement('tr', null, ...block.header.map((cell, cellIndex) => React.createElement('th', {
                key: `${key}-h-${cellIndex}`,
                style: { textAlign: 'left', padding: '4px 8px', borderBottom: `1px solid ${color.border2}`, fontWeight: 600, whiteSpace: 'nowrap' },
              }, ...renderInline(cell, `${key}-h-${cellIndex}`)))),
            ),
            React.createElement('tbody', null, ...block.rows.map((row, rowIndex) => React.createElement('tr', { key: `${key}-r-${rowIndex}` },
              ...row.map((cell, cellIndex) => React.createElement('td', {
                key: `${key}-r-${rowIndex}-${cellIndex}`,
                style: { padding: '4px 8px', borderBottom: `1px solid ${color.border1}`, verticalAlign: 'top' },
              }, ...renderInline(cell, `${key}-r-${rowIndex}-${cellIndex}`))))),
            ),
          ),
        )
      case 'hr':
        return React.createElement('div', { key, style: { height: 1, background: color.border1, margin: '10px 0' } })
      default:
        return null
    }
  }))
}