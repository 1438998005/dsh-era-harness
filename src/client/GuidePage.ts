/**
 * Right-sidebar 「Era 指南」 page. Everything is bundled offline data; no
 * network calls and no Host→Client RPC. Only rendered inside Era sessions.
 */

import * as React from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  GUIDE_ARTICLES,
  GUIDE_ARTICLES_BY_ID,
  GUIDE_CATEGORIES,
  GUIDE_CREDITS,
  GUIDE_DATA,
  GUIDE_GLOSSARY,
  GUIDE_KNOWLEDGE_PLAIN,
  GUIDE_MANUAL_GROUPS,
  GUIDE_TOUR,
} from '../guide/data/index.ts'
import type { GuideArticle, GuideCategory, GuideSearchHit, GlossaryEntry } from '../guide/types.ts'
import { searchGuide } from '../guide/query.ts'
import { buildExplainPrompt, copyText } from './prefill.ts'
import { useIsEra, presetInfoOf, readSessionPreset } from './gate.ts'
import { reopenOnboarding } from './storage.ts'
import {
  badgeStyle,
  baseTextStyle,
  buttonBaseStyle,
  cardStyle,
  color,
  font,
  ghostButtonStyle,
  inputStyle,
  primaryButtonStyle,
  radius,
} from './styles.ts'
import { EraBadge, EraButton, EraInput } from './ui/primitives.ts'
import { EraMarkdown } from './ui/Markdown.ts'
import { describePrefill, prefillFromProps, useDraftState } from './ui/useDraft.ts'

type View = 'articles' | 'glossary' | 'manual' | 'knowledge' | 'tour' | 'kb' | 'memory' | 'update'

const CATEGORY_COLORS: Record<GuideCategory, string> = {
  basics: color.brand,
  kojo: 'var(--dsw-alias-state-warn-label, #b7791f)',
  self: 'var(--dsw-alias-state-success-primary, #2f9e5f)',
  workflow: 'var(--dsw-alias-label-primary-bluish, #3b6fd8)',
  faq: 'var(--dsw-alias-label-error, #d64545)',
}

const PANEL_PROMPTS = {
  kbCreate: '请帮我建一个专属知识库，名字叫：…（请把这里改成你的库名）。先调用 era_kb_scaffold 建骨架，再读工作区文件整理 index.md，每条注明出处；拿不准的标「未确认」。',
  kbList: '请列出我的专属知识库（era_kb_list），并告诉我每个库里有什么。',
  kbAsk: '请先读我的专属知识库（era_kb_list / era_kb_read），再回答：…（请填问题）。',
  memoryList: '请列出我的全局记忆（era_memory list）。',
  memoryAdd: '请帮我记住：…（请填要记的内容，最多 200 字）',
  memoryRemove: '请先列出我的全局记忆，然后帮我删掉：…（请填要删的条目）',
  updateCheck: '请检查 eraTW 的更新（era_update_check），只给我计划摘要，先不要写入，也不要改文件。',
  updateLocal: '请从本地目录（路径我稍后填）检查 eraTW 更新（era_update_check localPath），只给计划，先不要应用。',
} as const

function creditLabel(id: string): string {
  return GUIDE_CREDITS.find(credit => credit.id === id)?.label ?? id
}

function readWorkspace(props: Record<string, unknown>): string {
  const sessionId = props.sessionId
  const useSessions = props.useSessions
  if (typeof sessionId !== 'string' || typeof useSessions !== 'function') return ''
  try {
    const value = (useSessions as (selector: (state: unknown) => unknown) => unknown)(state => {
      const session = (state as { byId?: Record<string, Record<string, unknown>> } | undefined)?.byId?.[sessionId]
      if (session === undefined) return ''
      const workspace = session.workspace as { path?: unknown } | undefined
      const header = session.header as { cwd?: unknown } | undefined
      const candidates = [workspace?.path, session.workspaceRoot, session.cwd, header?.cwd, session.workspaceId]
      const found = candidates.find(item => typeof item === 'string' && item !== '')
      return typeof found === 'string' ? found : ''
    })
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

function categoryTitle(id: GuideCategory): string {
  return GUIDE_CATEGORIES.find(category => category.id === id)?.title ?? id
}

function NavButton(props: { active: boolean; label: string; count?: string; onClick: () => void }): React.ReactElement {
  const style: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    width: '100%',
    padding: '6px 8px',
    borderRadius: radius.sm,
    border: '1px solid transparent',
    background: props.active ? color.bgLayer2 : 'transparent',
    color: props.active ? color.textPrimary : color.textSecondary,
    fontFamily: font.family,
    fontSize: 12,
    lineHeight: 1.4,
    textAlign: 'left',
    cursor: 'pointer',
  }
  return React.createElement('button', {
    type: 'button',
    'aria-current': props.active ? 'true' : undefined,
    onClick: props.onClick,
    style,
  },
    React.createElement('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, props.label),
    props.count !== undefined
      ? React.createElement('span', { style: { color: color.textTertiary, fontSize: 11 } }, props.count)
      : null,
  )
}

function SmallButton(props: { children: ReactNode; onClick: () => void; variant?: 'default' | 'primary' | 'ghost'; title?: string; style?: CSSProperties; action?: string }): React.ReactElement {
  return React.createElement(EraButton, {
    onClick: props.onClick,
    variant: props.variant ?? 'default',
    ...(props.title !== undefined ? { title: props.title } : {}),
    ...(props.style !== undefined ? { style: props.style } : {}),
    ...(props.action !== undefined ? { 'data-era-action': props.action } : {}),
  }, props.children)
}

function ArticleCard(props: { article: GuideArticle; onOpen: () => void }): React.ReactElement {
  return React.createElement('button', {
    type: 'button',
    'data-era-article': props.article.id,
    onClick: props.onOpen,
    style: {
      ...cardStyle,
      display: 'block',
      width: '100%',
      textAlign: 'left',
      cursor: 'pointer',
      background: color.bgBase,
      padding: '10px 12px',
    },
  },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' } },
      React.createElement(EraBadge, { style: { color: CATEGORY_COLORS[props.article.category], background: color.bgLayer2 } }, categoryTitle(props.article.category)),
      React.createElement('span', { style: { fontWeight: 600, fontSize: 13 } }, props.article.title),
    ),
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12, lineHeight: 1.55 } }, props.article.summary),
  )
}

function ArticleReader(props: {
  article: GuideArticle
  onBack: () => void
  onOpenArticle: (id: string) => void
  onExplain: (title: string) => void
  onCopy: (text: string) => void
}): React.ReactElement {
  const prompt = buildExplainPrompt(props.article.title)
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 12 } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      React.createElement(EraButton, { variant: 'ghost', onClick: props.onBack, style: { height: 24, fontSize: 12 } }, '← 返回文章列表'),
      React.createElement(EraBadge, { style: { color: CATEGORY_COLORS[props.article.category] } }, categoryTitle(props.article.category)),
    ),
    React.createElement('h2', { style: { margin: 0, fontSize: 18, lineHeight: 1.35 } }, props.article.title),
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 13, lineHeight: 1.6 } }, props.article.summary),
    React.createElement(EraMarkdown, { text: props.article.body }),
    props.article.relatedIds !== undefined && props.article.relatedIds.length > 0
      ? React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 } },
        React.createElement('span', { style: { fontSize: 12, color: color.textTertiary } }, '相关文章：'),
        ...props.article.relatedIds.map(id => React.createElement('button', {
          key: id,
          type: 'button',
          onClick: () => { props.onOpenArticle(id) },
          style: { ...badgeStyle, border: `1px solid ${color.border1}`, background: color.bgBase, color: color.brand, cursor: 'pointer' },
        }, GUIDE_ARTICLES_BY_ID[id]?.title ?? id)),
      )
      : null,
    props.article.credits !== undefined && props.article.credits.length > 0
      ? React.createElement('div', { style: { fontSize: 11, color: color.textTertiary, lineHeight: 1.5 } }, `参考出处：${props.article.credits.map(creditLabel).join('；')}`)
      : null,
    React.createElement('div', { style: { fontSize: 11, color: color.dimmed, lineHeight: 1.5 } }, `核验：${props.article.verified}`),
    React.createElement('div', {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        alignItems: 'center',
        paddingTop: 8,
        borderTop: `1px solid ${color.border1}`,
      },
    },
      React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onExplain(props.article.title) }, 'data-era-action': 'explain-article' }, '我还是听不懂，请详细解释'),
      React.createElement(EraButton, { onClick: () => { props.onCopy(prompt) } }, '复制提示词'),
      React.createElement('span', { style: { fontSize: 11, color: color.textTertiary } }, '只填入输入框 / 复制，不会自动发送'),
    ),
  )
}

function GlossaryView(props: { entry: GlossaryEntry | undefined; onSelect: (term: string) => void; onBack: () => void }): React.ReactElement {
  if (props.entry === undefined) {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      React.createElement('div', { style: { color: color.textSecondary, fontSize: 12 } }, '术语表：先看一句话，再点开看完整解释。'),
      ...GUIDE_GLOSSARY.map(term => React.createElement('button', {
        key: term.term,
        type: 'button',
        onClick: () => { props.onSelect(term.term) },
        style: { ...cardStyle, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', background: color.bgBase },
      },
        React.createElement('div', { style: { fontWeight: 600, fontSize: 13, marginBottom: 2 } },
          term.term,
          term.aliases !== undefined && term.aliases.length > 0
            ? React.createElement('span', { style: { fontWeight: 400, color: color.textTertiary, fontSize: 11, marginLeft: 6 } }, `又称：${term.aliases.join('、')}`)
            : null,
        ),
        React.createElement('div', { style: { color: color.textSecondary, fontSize: 12 } }, term.short),
      )),
    )
  }
  const entry = props.entry
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    React.createElement(EraButton, { variant: 'ghost', onClick: props.onBack, style: { height: 24, fontSize: 12, alignSelf: 'flex-start' } }, '← 返回术语表'),
    React.createElement('h2', { style: { margin: 0, fontSize: 18 } }, entry.term),
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 13 } }, entry.short),
    React.createElement(EraMarkdown, { text: entry.body }),
    entry.seeAlso !== undefined && entry.seeAlso.length > 0
      ? React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } },
        React.createElement('span', { style: { fontSize: 12, color: color.textTertiary } }, '另见：'),
        ...entry.seeAlso.map(also => React.createElement('button', {
          key: also,
          type: 'button',
          onClick: () => { props.onSelect(also) },
          style: { ...badgeStyle, border: `1px solid ${color.border1}`, background: color.bgBase, color: color.brand, cursor: 'pointer' },
        }, also)),
      )
      : null,
  )
}

function ManualView(props: { onOpenArticle: (id: string) => void; onAsk: (text: string) => void }): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12 } }, '手册导读：按主题把 era_reference 里的常用指令串起来。先读相关文章，再让 AI 查具体指令。'),
    ...GUIDE_MANUAL_GROUPS.map(group => React.createElement('div', { key: group.id, style: { ...cardStyle, background: color.bgBase } },
      React.createElement('div', { style: { fontWeight: 600, fontSize: 13, marginBottom: 4 } }, group.title),
      React.createElement('div', { style: { color: color.textSecondary, fontSize: 12, marginBottom: 6 } }, group.whatYouLearn),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 } },
        ...group.queries.map(query => React.createElement(EraBadge, { key: query }, query)),
      ),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
        React.createElement(EraButton, { onClick: () => { props.onOpenArticle(group.articleId) }, style: { height: 24, fontSize: 12 } }, '读相关文章'),
        React.createElement(EraButton, {
          onClick: () => { props.onAsk(`请用 era_search_reference 查这些指令并用白话逐个解释：${group.queries.join('、')}；先不要修改任何文件。`) },
          style: { height: 24, fontSize: 12 },
        }, '让 AI 查手册'),
      ),
    )),
  )
}

function KnowledgeView(props: { onAsk: (text: string) => void }): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12 } }, '知识白话：把内嵌的 8 条纪律/机制知识翻译成人话。完整条目可让 AI 用 era_knowledge 读取。'),
    ...GUIDE_KNOWLEDGE_PLAIN.map(card => React.createElement('div', { key: card.knowledgeId, style: { ...cardStyle, background: color.bgBase } },
      React.createElement('div', { style: { fontWeight: 600, fontSize: 13, marginBottom: 4 } }, card.title),
      React.createElement('div', { style: { fontSize: 13, lineHeight: 1.6, marginBottom: 4 } }, card.oneLiner),
      React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, marginBottom: 2 } }, `为什么重要：${card.whyItMatters}`),
      React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, marginBottom: 8 } }, `什么时候问 AI：${card.whenToAskAI}`),
      React.createElement(EraButton, {
        onClick: () => { props.onAsk(`请用 era_knowledge 读取「${card.knowledgeId}」，再用白话一步步讲给我听，先不要修改任何文件。`) },
        style: { height: 24, fontSize: 12 },
      }, '让 AI 展开讲这条'),
    )),
  )
}

function TourView(): React.ReactElement {
  const groups: Array<{ title: string; items: typeof GUIDE_TOUR }> = []
  for (const item of GUIDE_TOUR) {
    const existing = groups.find(group => group.title === item.groupTitle)
    if (existing !== undefined) {
      (existing.items as Array<typeof item>).push(item)
    } else {
      groups.push({ title: item.groupTitle, items: [item] as unknown as typeof GUIDE_TOUR })
    }
  }
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12 } }, '功能导览：对照当前 dsh 界面，告诉你每个入口在哪、点了会怎样。'),
    ...groups.map(group => React.createElement('div', { key: group.title, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
      React.createElement('div', { style: { fontWeight: 600, fontSize: 13 } }, group.title),
      ...group.items.map(item => React.createElement('div', { key: item.id, style: { ...cardStyle, background: color.bgBase } },
        React.createElement('div', { style: { fontSize: 12, marginBottom: 2 } }, React.createElement('strong', null, '在哪：'), item.where),
        React.createElement('div', { style: { fontSize: 12, marginBottom: 2 } }, React.createElement('strong', null, '点了会怎样：'), item.how),
        React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, marginBottom: 2 } }, React.createElement('strong', null, '小提示：'), item.tip),
        React.createElement('div', { style: { fontSize: 11, color: color.dimmed } }, `核验：${item.verified}`),
      )),
    )),
  )
}

function PanelView(props: {
  view: 'kb' | 'memory' | 'update'
  onPrompt: (text: string) => void
  onCopy: (text: string) => void
}): React.ReactElement {
  const item = (text: string): React.ReactElement => React.createElement('div', { style: { fontSize: 12, lineHeight: 1.65, color: color.textSecondary } }, text)
  if (props.view === 'kb') {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      React.createElement('h3', { style: { margin: 0, fontSize: 15 } }, '专属知识库'),
      item('把本工程的领域知识整理成 Markdown，放在 <工作区>/.era-harness/knowledge/<slug>/（kb.json + index.md + 分片）。Era 会话只自动注入索引摘要（≤4KB），并标明「参考不是铁律」。'),
      item('新建、查看、提问都通过对话让 AI 调 era_kb_scaffold / era_kb_list / era_kb_read；不提供自定义表单。'),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
        React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onPrompt(PANEL_PROMPTS.kbCreate) }, style: { height: 26, fontSize: 12 } }, '填入：新建知识库提示词'),
        React.createElement(EraButton, { onClick: () => { props.onPrompt(PANEL_PROMPTS.kbList) }, style: { height: 26, fontSize: 12 } }, '填入：查看已有知识库'),
        React.createElement(EraButton, { onClick: () => { props.onPrompt(PANEL_PROMPTS.kbAsk) }, style: { height: 26, fontSize: 12 } }, '填入：用知识库回答'),
        React.createElement(EraButton, { variant: 'ghost', onClick: () => { props.onCopy(PANEL_PROMPTS.kbCreate) }, style: { height: 26, fontSize: 12 } }, '复制新建模板'),
      ),
    )
  }
  if (props.view === 'memory') {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      React.createElement('h3', { style: { margin: 0, fontSize: 15 } }, '全局记忆'),
      item('跨项目的小型长期笔记：最多 50 条、每条 200 字，存在 DSH_HOME/era-harness/global-memory.json；Era 会话注入 ≤4KB。适合记偏好与约定，不适合放长文档或密钥。'),
      item('增删改查都让 AI 调 era_memory（list / add / update / remove）；关闭方式见配置项说明。'),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
        React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onPrompt(PANEL_PROMPTS.memoryAdd) }, style: { height: 26, fontSize: 12 } }, '填入：帮我记住…'),
        React.createElement(EraButton, { onClick: () => { props.onPrompt(PANEL_PROMPTS.memoryList) }, style: { height: 26, fontSize: 12 } }, '填入：查看全局记忆'),
        React.createElement(EraButton, { onClick: () => { props.onPrompt(PANEL_PROMPTS.memoryRemove) }, style: { height: 26, fontSize: 12 } }, '填入：删掉一条…'),
      ),
    )
  }
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    React.createElement('h3', { style: { margin: 0, fontSize: 15 } }, '游戏更新（一键更新 eraTW）'),
    item('先只读检查（era_update_check）→ 看计划与冲突 → 你确认后用 era_update_apply 应用；应用前会自动在 <gameRoot>/_备份/ 留备份并写状态文件，随时可 era_update_rollback。'),
    item('应用与回滚即使「权限全开」也会弹出审批；本页不直接写盘，只负责把提示词填进输入框。'),
    React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
      React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onPrompt(PANEL_PROMPTS.updateCheck) }, style: { height: 26, fontSize: 12 } }, '填入：检查更新（只读）'),
      React.createElement(EraButton, { onClick: () => { props.onPrompt(PANEL_PROMPTS.updateLocal) }, style: { height: 26, fontSize: 12 } }, '填入：从本地目录检查'),
    ),
    item('回滚：对 AI 说「用 era_update_rollback 回滚最近一次更新（先 dryRun 看会还原哪些文件）」。'),
  )
}

function SearchResults(props: { hits: GuideSearchHit[]; query: string; onHit: (hit: GuideSearchHit) => void; onClear: () => void }): React.ReactElement {
  const kindLabel: Record<GuideSearchHit['kind'], string> = {
    article: '文章',
    glossary: '术语',
    knowledge: '知识白话',
    manual: '手册',
    tour: '导览',
  }
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      React.createElement('span', { style: { fontSize: 12, color: color.textSecondary } }, `搜索「${props.query}」命中 ${props.hits.length} 条`),
      React.createElement(EraButton, { variant: 'ghost', onClick: props.onClear, style: { height: 22, fontSize: 11 } }, '清除搜索'),
    ),
    props.hits.length === 0
      ? React.createElement('div', { style: { fontSize: 12, color: color.textSecondary } },
        '没有找到。试试这些词：',
        ...['乱码', '口上', '更新', '备份', '选模式'].map(word => React.createElement('button', {
          key: word,
          type: 'button',
          onClick: () => { props.onHit({ kind: 'article', id: word, title: word, snippet: '' }) },
          style: { ...badgeStyle, marginLeft: 4, border: `1px solid ${color.border1}`, cursor: 'pointer', background: color.bgBase, color: color.brand },
        }, word)),
      )
      : props.hits.map((hit, index) => React.createElement('button', {
        key: `${hit.kind}:${hit.id}:${index}`,
        type: 'button',
        onClick: () => { props.onHit(hit) },
        style: { ...cardStyle, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', background: color.bgBase },
      },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' } },
          React.createElement(EraBadge, null, kindLabel[hit.kind]),
          React.createElement('span', { style: { fontWeight: 600, fontSize: 13 } }, hit.title),
          React.createElement('span', { style: { fontSize: 11, color: color.textTertiary } }, hit.id),
        ),
        React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, lineHeight: 1.55 } }, hit.snippet),
      )),
  )
}

function SuggestedSearchCard(props: { onSelect: (word: string) => void }): React.ReactElement {
  const words = ['乱码', '口上', '更新', '备份', '选模式', '审批']
  return React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
    React.createElement('span', { style: { fontSize: 12, color: color.textTertiary } }, '试试搜索：'),
    ...words.map(word => React.createElement('button', {
      key: word,
      type: 'button',
      onClick: () => { props.onSelect(word) },
      style: { ...badgeStyle, border: `1px solid ${color.border1}`, background: color.bgBase, color: color.brand, cursor: 'pointer' },
    }, word)),
  )
}

function GuidePageInner(props: Record<string, unknown>): React.ReactElement {
  const presetInfo = presetInfoOf(readSessionPreset(props))
  const workspace = readWorkspace(props)
  const draftState = useDraftState(props)
  const [view, setView] = React.useState<View>('articles')
  const [category, setCategory] = React.useState<GuideCategory | 'all'>('all')
  const [articleId, setArticleId] = React.useState<string | undefined>(undefined)
  const [term, setTerm] = React.useState<string | undefined>(undefined)
  const [query, setQuery] = React.useState('')
  const [notice, setNotice] = React.useState('')

  const trimmedQuery = query.trim()
  const hits = trimmedQuery === '' ? [] : searchGuide(query, GUIDE_DATA, 20)

  const fillPrompt = (text: string): void => {
    if (!draftState.inputAvailable) {
      void copyText(text).then(copied => {
        setNotice(copied ? '已复制到剪贴板（没有发送），请粘贴到任一 Era 会话输入框。' : '当前没有可用的会话输入区：请先在 Era 会话里打开本页。')
      })
      return
    }
    const ok = prefillFromProps(props, draftState, text)
    if (ok) {
      setNotice('已填入输入框（没有发送，检查后再自己按发送）。')
      return
    }
    void copyText(text).then(copied => {
      setNotice(copied ? '没能写入输入框，已复制到剪贴板，请手动粘贴（没有发送）。' : '没能写入输入框，请手动复制提示词。')
    })
  }

  const copyPrompt = (text: string): void => {
    void copyText(text).then(copied => {
      setNotice(copied ? '已复制提示词到剪贴板（没有发送）。' : '复制失败，请手动选择文本复制。')
    })
  }

  const explain = (title: string): void => { fillPrompt(buildExplainPrompt(title)) }

  const openArticle = (id: string): void => {
    if (GUIDE_ARTICLES_BY_ID[id] === undefined) return
    setView('articles')
    setCategory('all')
    setArticleId(id)
    setQuery('')
  }

  const handleHit = (hit: GuideSearchHit): void => {
    if (hit.kind === 'article' && GUIDE_ARTICLES_BY_ID[hit.id] !== undefined) {
      openArticle(hit.id)
      return
    }
    if (hit.kind === 'glossary') {
      setTerm(hit.id)
      setView('glossary')
      setQuery('')
      return
    }
    if (hit.kind === 'knowledge') { setView('knowledge'); setQuery(''); return }
    if (hit.kind === 'manual') { setView('manual'); setQuery(''); return }
    if (hit.kind === 'tour') { setView('tour'); setQuery(''); return }
    // A suggested search word that was not a real hit: put it back into the box.
    setQuery(hit.id)
  }

  const selectedArticle = articleId !== undefined ? GUIDE_ARTICLES_BY_ID[articleId] : undefined
  const articles = category === 'all' ? GUIDE_ARTICLES : GUIDE_ARTICLES.filter(article => article.category === category)
  const selectedTerm = term !== undefined ? GUIDE_GLOSSARY.find(entry => entry.term === term) : undefined

  const pageStyle: CSSProperties = {
    ...baseTextStyle,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    width: '100%',
    boxSizing: 'border-box',
    padding: '12px 12px 10px',
    gap: 8,
    background: color.bgBase,
    overflow: 'hidden',
  }

  const sidebarStyle: CSSProperties = {
    flex: '0 0 170px',
    maxWidth: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    overflowY: 'auto',
    paddingRight: 4,
  }

  const contentStyle: CSSProperties = {
    flex: '1 1 260px',
    minWidth: 0,
    minHeight: 0,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    paddingRight: 4,
    paddingBottom: 8,
  }

  const renderContent = (): ReactNode => {
    if (trimmedQuery !== '') {
      return React.createElement(SearchResults, { hits, query: trimmedQuery, onHit: handleHit, onClear: () => { setQuery('') } })
    }
    if (view === 'articles') {
      if (selectedArticle !== undefined) {
        return React.createElement(ArticleReader, {
          article: selectedArticle,
          onBack: () => { setArticleId(undefined) },
          onOpenArticle: openArticle,
          onExplain: explain,
          onCopy: copyPrompt,
        })
      }
      return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
          React.createElement(EraButton, { variant: 'primary', onClick: () => { openArticle('what-is-era-harness') }, style: { height: 26, fontSize: 12 } }, '第一次用：先读这篇'),
          React.createElement(EraButton, { onClick: () => { openArticle('kojo-what-and-where') }, style: { height: 26, fontSize: 12 } }, '写口上'),
          React.createElement(EraButton, { onClick: () => { openArticle('project-structure') }, style: { height: 26, fontSize: 12 } }, '改本体'),
        ),
        React.createElement(SuggestedSearchCard, { onSelect: (word) => { setQuery(word) } }),
        ...articles.map(article => React.createElement(ArticleCard, {
          key: article.id,
          article,
          onOpen: () => { setArticleId(article.id) },
        })),
      )
    }
    if (view === 'glossary') {
      return React.createElement(GlossaryView, {
        entry: selectedTerm,
        onSelect: (next) => { setTerm(next) },
        onBack: () => { setTerm(undefined) },
      })
    }
    if (view === 'manual') {
      return React.createElement(ManualView, { onOpenArticle: openArticle, onAsk: fillPrompt })
    }
    if (view === 'knowledge') {
      return React.createElement(KnowledgeView, { onAsk: fillPrompt })
    }
    if (view === 'tour') {
      return React.createElement(TourView)
    }
    return React.createElement(PanelView, { view, onPrompt: fillPrompt, onCopy: copyPrompt })
  }

  return React.createElement('div', { 'data-era-guide-page': 'true', style: pageStyle },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      React.createElement('h1', { style: { margin: 0, fontSize: 16, lineHeight: 1.3 } }, 'Era 指南'),
      React.createElement(EraBadge, null, '离线 · 只填不发'),
      React.createElement('div', { style: { flex: 1 } }),
      React.createElement(EraButton, {
        variant: 'ghost',
        onClick: () => {
          reopenOnboarding()
          setNotice('已打开新手引导（关闭不会重置完成状态）。')
        },
        style: { height: 24, fontSize: 11 },
        'data-era-action': 'reopen-onboarding',
      }, '重新打开新手引导'),
    ),
    React.createElement('div', {
      'data-era-guide-status': 'true',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '8px 10px',
        borderRadius: radius.md,
        border: `1px solid ${color.border1}`,
        background: color.bgLayer1,
      },
    },
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
        React.createElement(EraBadge, { style: { background: color.brand, color: color.brandText } }, `模式：${presetInfo?.label ?? '未识别'}`),
        React.createElement(EraBadge, null, `身份：${presetInfo?.identity ?? '未知'}`),
        React.createElement(EraBadge, null, `写盘审批：${presetInfo?.approval ?? '未知'}`),
        React.createElement(EraBadge, { style: { maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' } }, `工作区：${workspace !== '' ? workspace : '看会话顶部的工作区选择器'}`),
      ),
      React.createElement('div', { style: { fontSize: 11, color: color.textTertiary, lineHeight: 1.5 } },
        '游戏目录（gameRoot）：以插件配置为准，留空时回落到会话工作区；不确定是否生效？问 AI：「我的游戏目录当前生效是哪个？」',
      ),
    ),
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      React.createElement(EraInput, {
        value: query,
        onChange: (value: string) => { setQuery(value) },
        placeholder: '搜索文章 / 术语 / 功能导览…（例如：乱码、口上、备份）',
        style: { flex: 1, minWidth: 0 },
        'aria-label': '搜索 Era 指南',
      }),
      query !== ''
        ? React.createElement(EraButton, { variant: 'ghost', onClick: () => { setQuery('') }, style: { height: 26, fontSize: 12 } }, '清除')
        : null,
    ),
    notice !== ''
      ? React.createElement('div', { role: 'status', style: { fontSize: 11, color: color.textSecondary, lineHeight: 1.5 } }, notice)
      : null,
    React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', flex: 1, minHeight: 0, gap: 10, alignItems: 'flex-start' } },
      React.createElement('nav', { 'aria-label': '指南导航', style: sidebarStyle },
        React.createElement('div', { style: { fontSize: 11, color: color.textTertiary, padding: '2px 8px' } }, '文章分类'),
        React.createElement(NavButton, {
          active: view === 'articles' && category === 'all' && selectedArticle === undefined,
          label: '全部文章',
          count: String(GUIDE_ARTICLES.length),
          onClick: () => { setView('articles'); setCategory('all'); setArticleId(undefined); setQuery('') },
        }),
        ...GUIDE_CATEGORIES.map(meta => React.createElement(NavButton, {
          key: meta.id,
          active: view === 'articles' && category === meta.id && selectedArticle === undefined,
          label: meta.title,
          count: String(GUIDE_ARTICLES.filter(article => article.category === meta.id).length),
          onClick: () => { setView('articles'); setCategory(meta.id); setArticleId(undefined); setQuery('') },
        })),
        React.createElement('div', { style: { height: 1, background: color.border1, margin: '6px 4px' } }),
        React.createElement(NavButton, { active: view === 'glossary', label: '术语表', count: String(GUIDE_GLOSSARY.length), onClick: () => { setView('glossary'); setTerm(undefined); setQuery('') } }),
        React.createElement(NavButton, { active: view === 'manual', label: '手册导读', count: String(GUIDE_MANUAL_GROUPS.length), onClick: () => { setView('manual'); setQuery('') } }),
        React.createElement(NavButton, { active: view === 'knowledge', label: '知识白话', count: String(GUIDE_KNOWLEDGE_PLAIN.length), onClick: () => { setView('knowledge'); setQuery('') } }),
        React.createElement(NavButton, { active: view === 'tour', label: '功能导览', count: String(GUIDE_TOUR.length), onClick: () => { setView('tour'); setQuery('') } }),
        React.createElement('div', { style: { height: 1, background: color.border1, margin: '6px 4px' } }),
        React.createElement(NavButton, { active: view === 'kb', label: '专属知识库', onClick: () => { setView('kb'); setQuery('') } }),
        React.createElement(NavButton, { active: view === 'memory', label: '全局记忆', onClick: () => { setView('memory'); setQuery('') } }),
        React.createElement(NavButton, { active: view === 'update', label: '游戏更新', onClick: () => { setView('update'); setQuery('') } }),
      ),
      React.createElement('div', { 'data-era-guide-content': 'true', style: contentStyle }, renderContent()),
    ),
  )
}

export function GuidePage(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(GuidePageInner, props)
}