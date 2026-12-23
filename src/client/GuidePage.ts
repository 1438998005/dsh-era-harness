/**
 * Right-sidebar 「Era 工作台」. Five peer sections: 总览 / 上手指南 / 专属知识库 /
 * 全局记忆 / 游戏更新. Everything is bundled offline data; there are no network
 * calls and no Host→Client RPC. Only rendered inside Era sessions.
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
import { ERA_PRESET_IDS, presetInfoOf, readSessionPreset, type EraPresetInfo } from './gate.ts'
import { reopenOnboarding } from './storage.ts'
import { codeStyle, color } from './styles.ts'
import { EraButton, EraInput } from './ui/primitives.ts'
import { EraMarkdown } from './ui/Markdown.ts'
import { prefillFromProps, useDraftState } from './ui/useDraft.ts'

type Section = 'overview' | 'guide' | 'kb' | 'memory' | 'update'
type GuideTab = 'articles' | 'glossary' | 'manual' | 'knowledge' | 'tour'
type IconName =
  | 'home'
  | 'book'
  | 'kb'
  | 'memory'
  | 'update'
  | 'spark'
  | 'search'
  | 'arrowLeft'
  | 'arrowRight'
  | 'check'
  | 'copy'
  | 'refresh'
  | 'folder'
  | 'shield'
  | 'plus'
  | 'list'
  | 'edit'
  | 'trash'
  | 'undo'
  | 'clock'
  | 'download'

const ICON_PATHS: Record<IconName, readonly string[]> = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M9.5 21v-6h5v6'],
  book: ['M2 5.5A2 2 0 0 1 4 3.5h5v17H4a2 2 0 0 1-2-2z', 'M22 5.5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 0 2-2z'],
  kb: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6'],
  memory: ['M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7z', 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z', 'M5 14l.6 1.4L7 16l-1.4.6L5 18l-.6-1.4L3 16l1.4-.6z'],
  update: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
  spark: ['M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z', 'M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  arrowLeft: ['M19 12H5', 'M11 18l-6-6 6-6'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  check: ['M5 12.5l4.5 4.5L19 7'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  refresh: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  shield: ['M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z', 'M9 12l2 2 4-4'],
  plus: ['M12 5v14', 'M5 12h14'],
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  edit: ['M4 20h4l11-11-4-4L4 16z', 'M13.5 6.5l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3'],
  clock: ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 20h16'],
}

function Icon(props: { name: IconName; size?: number }): React.ReactElement {
  const size = props.size ?? 16
  return React.createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    style: { display: 'block', flex: 'none' },
  }, ...ICON_PATHS[props.name].map((d, index) => React.createElement('path', { key: index, d })))
}

const CATEGORY_COLORS: Record<GuideCategory, string> = {
  basics: color.accent,
  kojo: 'var(--dsw-alias-state-warn-label, #b7791f)',
  self: 'var(--dsw-alias-state-success-primary, #2f9e5f)',
  workflow: 'var(--dsw-alias-state-business-primary, #4f6ef7)',
  faq: 'var(--dsw-alias-state-error-primary, #d64545)',
}

const PANEL_PROMPTS = {
  kbCreate: '请帮我建一个专属知识库，名字叫：…（请把这里改成你的库名）。先调用 era_kb_scaffold 建骨架，再读工作区文件整理 index.md，每条注明出处；拿不准的标「未确认」。',
  kbList: '请列出我的专属知识库（era_kb_list），并告诉我每个库里有什么。',
  kbAsk: '请先读我的专属知识库（era_kb_list / era_kb_read），再回答：…（请填问题）。',
  memoryList: '请列出我的全局记忆（era_memory list）。',
  memoryAdd: '请帮我记住：…（请填要记的内容，最多 200 字）',
  memoryUpdate: '请先列出我的全局记忆（era_memory list），然后把内容为「…」的那条改成：…（请填修改后的内容）。',
  memoryRemove: '请先列出我的全局记忆，然后帮我删掉：…（请填要删的条目）',
  updateCheck: '请检查 eraTW 的更新（era_update_check），只给我计划摘要，先不要写入，也不要改文件。',
  updateLocal: '请从本地目录（路径我稍后填）检查 eraTW 更新（era_update_check localPath），只给计划，先不要应用。',
  updateApply: '请基于刚才 era_update_check 返回的 planHash 应用更新（era_update_apply）。先列出将写入/删除的文件与冲突；有冲突我会给 resolutions（mine 保留本地 / theirs 用社区版）。应用前请让我确认审批。',
  updateRollback: '请先用 era_update_rollback dryRun 查看最近一次更新备份会还原哪些文件，不要真正写入；我确认后再帮我回滚。',
} as const

const SECTIONS: ReadonlyArray<{ id: Section; label: string; sub: string; icon: IconName }> = [
  { id: 'overview', label: '总览', sub: '一屏看全工作台', icon: 'home' },
  { id: 'guide', label: '上手指南', sub: `${GUIDE_ARTICLES.length} 篇文章 · 术语 · 手册`, icon: 'book' },
  { id: 'kb', label: '专属知识库', sub: '项目私有 Markdown', icon: 'kb' },
  { id: 'memory', label: '全局记忆', sub: '跨会话偏好与约定', icon: 'memory' },
  { id: 'update', label: '游戏更新', sub: '检查 · 应用 · 回滚', icon: 'update' },
]

const GUIDE_TABS: ReadonlyArray<{ id: GuideTab; label: string; count: number }> = [
  { id: 'articles', label: '文章', count: GUIDE_ARTICLES.length },
  { id: 'glossary', label: '术语表', count: GUIDE_GLOSSARY.length },
  { id: 'manual', label: '手册导读', count: GUIDE_MANUAL_GROUPS.length },
  { id: 'knowledge', label: '知识白话', count: GUIDE_KNOWLEDGE_PLAIN.length },
  { id: 'tour', label: '功能导览', count: GUIDE_TOUR.length },
]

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

function inlineCode(children: ReactNode, style?: CSSProperties): React.ReactElement {
  return React.createElement('code', { style: { ...codeStyle, ...style } }, children)
}

function PageHeader(props: {
  icon: IconName
  eyebrow: string
  title: string
  description?: string
  badge?: string
  actions?: ReactNode
}): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' } },
    React.createElement('span', { className: 'era-module-icon' }, React.createElement(Icon, { name: props.icon, size: 18 })),
    React.createElement('div', { style: { flex: '1 1 250px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 } },
      React.createElement('div', { style: { fontSize: 10.5, fontWeight: 700, letterSpacing: '0.07em', color: color.accent } }, props.eyebrow.toUpperCase()),
      React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        React.createElement('h2', { style: { margin: 0, fontSize: 18, lineHeight: 1.3, fontWeight: 650 } }, props.title),
        props.badge !== undefined ? React.createElement('span', { className: 'era-badge' }, props.badge) : null,
      ),
      props.description !== undefined
        ? React.createElement('div', { style: { fontSize: 12, lineHeight: 1.65, color: color.textSecondary } }, props.description)
        : null,
    ),
    props.actions !== undefined
      ? React.createElement('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 } }, props.actions)
      : null,
  )
}

function StepCard(props: { index: string; title: string; children?: ReactNode }): React.ReactElement {
  return React.createElement('div', { className: 'era-step-card' },
    React.createElement('span', { className: 'era-step-num' }, props.index),
    React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 4 } }, props.title),
    React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.65, color: color.textSecondary } }, props.children),
  )
}

function PromptActionCard(props: {
  icon: IconName
  title: string
  desc: ReactNode
  buttonLabel: string
  primary?: boolean
  onPrompt: () => void
  onCopy?: () => void
}): React.ReactElement {
  return React.createElement('div', { className: 'era-card era-action-card' },
    React.createElement('div', { className: 'era-action-title' },
      React.createElement('span', { style: { color: color.accent, display: 'flex' } }, React.createElement(Icon, { name: props.icon, size: 15 })),
      React.createElement('span', null, props.title),
    ),
    React.createElement('div', { className: 'era-action-desc' }, props.desc),
    React.createElement('div', { className: 'era-action-row' },
      React.createElement(EraButton, {
        variant: props.primary === true ? 'primary' : 'default',
        onClick: props.onPrompt,
      }, props.buttonLabel),
      props.onCopy !== undefined
        ? React.createElement(EraButton, {
          variant: 'ghost',
          onClick: props.onCopy,
          title: '复制提示词模板',
          'aria-label': `复制「${props.title}」提示词`,
        }, React.createElement(Icon, { name: 'copy', size: 13 }))
        : null,
    ),
  )
}

function InfoBullet(props: { icon: IconName; tone?: string; children?: ReactNode }): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 11.5, lineHeight: 1.65, color: color.textSecondary } },
    React.createElement('span', { style: { display: 'flex', marginTop: 2, color: props.tone ?? color.accent } }, React.createElement(Icon, { name: props.icon, size: 13 })),
    React.createElement('span', { style: { minWidth: 0 } }, props.children),
  )
}

// ── Overview ────────────────────────────────────────────────────────────────

function OverviewPage(props: {
  presetInfo: EraPresetInfo | undefined
  workspace: string
  onNavigate: (section: Section) => void
  onReopen: () => void
}): React.ReactElement {
  const modules: ReadonlyArray<{ id: Section; icon: IconName; title: string; desc: string; meta: string }> = [
    {
      id: 'guide',
      icon: 'book',
      title: '上手指南',
      desc: `${GUIDE_ARTICLES.length} 篇原创文章、${GUIDE_GLOSSARY.length} 条术语、手册导读、知识白话与功能导览。从「这是什么」到「改坏了怎么救」。`,
      meta: '先读后写 · 可搜索 · 可复制提示词',
    },
    {
      id: 'kb',
      icon: 'kb',
      title: '专属知识库',
      desc: '把本工程的设定、命名约定与踩坑记录整理成 Markdown；Era 会话自动注入索引摘要，AI 按需读取分片。',
      meta: '3 个工具 · 工作区私有 · ≤4KB 注入',
    },
    {
      id: 'memory',
      icon: 'memory',
      title: '全局记忆',
      desc: '跨项目记住你的偏好与约定：最多 50 条、每条 200 字，只在 Era 会话注入，适合记短约定而非长文档。',
      meta: '4 个动作 · 50 条上限 · 可关闭',
    },
    {
      id: 'update',
      icon: 'update',
      title: '游戏更新',
      desc: '一键检查、应用并自动备份 eraTW 更新；支持本地目录 / tar.gz 源，随时可回滚，应用与回滚始终弹审批。',
      meta: '3 个工具 · 备份 / 审批 / 回滚',
    },
  ]
  const stats: ReadonlyArray<{ value: string; label: string }> = [
    { value: String(GUIDE_ARTICLES.length), label: '篇上手指南' },
    { value: String(GUIDE_GLOSSARY.length), label: '条术语解释' },
    { value: '4', label: '个对等板块' },
    { value: '23', label: '个 Era 工具' },
  ]
  const facts: ReadonlyArray<{ label: string; value: string }> = [
    { label: '模式', value: props.presetInfo?.label ?? '未识别' },
    { label: '身份', value: props.presetInfo?.identity ?? '未知' },
    { label: '写盘审批', value: props.presetInfo?.approval ?? '未知' },
    { label: '工作区', value: props.workspace !== '' ? props.workspace : '看会话顶部选择器' },
  ]
  return React.createElement(React.Fragment, null,
    React.createElement('div', { className: 'era-hero' },
      React.createElement('div', { style: { position: 'relative', zIndex: 1 } },
        React.createElement('div', { style: { fontSize: 10.5, fontWeight: 700, letterSpacing: '0.1em', color: color.accent, marginBottom: 6 } }, 'ERA WORKSPACE · DSH'),
        React.createElement('div', { className: 'era-hero-title' }, '把 eraTW 工程放进一个对话里，读、写、诊断都有边界。'),
        React.createElement('div', { className: 'era-hero-desc' },
          'dsh 版 Era 编辑模式把 ERB 读写、ERABASIC 手册、日志诊断、专属知识库、全局记忆与一键更新收进同一张工作台；它不会静默改文件，也不替代你做决定。',
        ),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 14 } },
          React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onNavigate('guide') }, 'data-era-action': 'overview-open-guide' },
            '打开上手指南', React.createElement(Icon, { name: 'arrowRight', size: 13 }),
          ),
          React.createElement(EraButton, { onClick: () => { props.onNavigate('update') } }, '检查游戏更新'),
          React.createElement(EraButton, { variant: 'ghost', onClick: props.onReopen }, '重新打开新手引导'),
        ),
      ),
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 } },
      ...stats.map(stat => React.createElement('div', { key: stat.label, className: 'era-stat-tile' },
        React.createElement('span', { className: 'era-stat-value' }, stat.value),
        React.createElement('span', { className: 'era-stat-label' }, stat.label),
      )),
    ),
    React.createElement('div', { className: 'era-section-title', style: { marginTop: 2 } }, '四大板块'),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 } },
      ...modules.map(module => React.createElement('button', {
        key: module.id,
        type: 'button',
        className: 'era-card era-card-interactive',
        'data-era-nav-card': module.id,
        onClick: () => { props.onNavigate(module.id) },
        style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 13 },
      },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          React.createElement('span', { className: 'era-module-icon', style: { width: 30, height: 30, borderRadius: 9 } }, React.createElement(Icon, { name: module.icon, size: 16 })),
          React.createElement('span', { style: { fontSize: 13, fontWeight: 600 } }, module.title),
          React.createElement('span', { style: { marginLeft: 'auto', color: color.textTertiary, display: 'flex' } }, React.createElement(Icon, { name: 'arrowRight', size: 14 })),
        ),
        React.createElement('div', { style: { flex: 1, fontSize: 11.5, lineHeight: 1.65, color: color.textSecondary } }, module.desc),
        React.createElement('div', { style: { fontSize: 10.5, color: color.textTertiary } }, module.meta),
      )),
    ),
    React.createElement('div', { className: 'era-section-title', style: { marginTop: 2 } }, '当前会话'),
    React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 13 } },
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 } },
        ...facts.map(fact => React.createElement('div', { key: fact.label, style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
          React.createElement('span', { style: { fontSize: 10.5, color: color.textTertiary } }, fact.label),
          React.createElement('span', { title: fact.value, style: { fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, fact.value),
        )),
      ),
      React.createElement('div', { style: { fontSize: 11, lineHeight: 1.6, color: color.textTertiary, borderTop: `1px solid ${color.border1}`, paddingTop: 8 } },
        '游戏目录（gameRoot）：以插件配置为准，留空时回落到当前会话工作区。不确定是否生效？直接问 AI：「我的游戏目录当前生效是哪个？」',
      ),
    ),
  )
}

// ── Guide library ───────────────────────────────────────────────────────────

function ArticleCard(props: { article: GuideArticle; onOpen: () => void }): React.ReactElement {
  return React.createElement('button', {
    type: 'button',
    'data-era-article': props.article.id,
    className: 'era-card era-card-interactive',
    onClick: props.onOpen,
    style: { display: 'flex', flexDirection: 'column', gap: 5, padding: '11px 12px' },
  },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      React.createElement('span', { style: { width: 6, height: 6, borderRadius: 999, background: CATEGORY_COLORS[props.article.category], flex: 'none' } }),
      React.createElement('span', { style: { fontSize: 10.5, fontWeight: 600, color: color.textTertiary } }, categoryTitle(props.article.category)),
    ),
    React.createElement('div', { style: { fontSize: 13, fontWeight: 600, lineHeight: 1.4 } }, props.article.title),
    React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.55, color: color.textSecondary } }, props.article.summary),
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
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 8 } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      React.createElement(EraButton, { variant: 'ghost', onClick: props.onBack, style: { height: 26, fontSize: 11 } },
        React.createElement(Icon, { name: 'arrowLeft', size: 13 }), '返回文章列表',
      ),
      React.createElement('span', { className: 'era-badge', style: { color: CATEGORY_COLORS[props.article.category] } }, categoryTitle(props.article.category)),
      React.createElement('span', { style: { marginLeft: 'auto', fontSize: 10.5, color: color.textTertiary } }, `核验：${props.article.verified}`),
    ),
    React.createElement('h3', { style: { margin: 0, fontSize: 20, lineHeight: 1.35, fontWeight: 650 } }, props.article.title),
    React.createElement('div', { style: { fontSize: 12.5, lineHeight: 1.65, color: color.textSecondary } }, props.article.summary),
    React.createElement('div', { className: 'era-prose' }, React.createElement(EraMarkdown, { text: props.article.body })),
    props.article.relatedIds !== undefined && props.article.relatedIds.length > 0
      ? React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } },
        React.createElement('span', { style: { fontSize: 11, color: color.textTertiary } }, '相关文章'),
        ...props.article.relatedIds.map(id => React.createElement('button', {
          key: id,
          type: 'button',
          className: 'era-chip',
          onClick: () => { props.onOpenArticle(id) },
        }, GUIDE_ARTICLES_BY_ID[id]?.title ?? id)),
      )
      : null,
    props.article.credits !== undefined && props.article.credits.length > 0
      ? React.createElement('div', { style: { fontSize: 10.5, color: color.textTertiary, lineHeight: 1.5 } }, `参考出处：${props.article.credits.map(creditLabel).join('；')}`)
      : null,
    React.createElement('div', {
      className: 'era-card',
      style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 10 },
    },
      React.createElement(EraButton, { variant: 'primary', onClick: () => { props.onExplain(props.article.title) }, 'data-era-action': 'explain-article' }, '我还是听不懂，请详细解释'),
      React.createElement(EraButton, { onClick: () => { props.onCopy(prompt) } }, '复制提示词'),
      React.createElement('span', { style: { fontSize: 10.5, color: color.textTertiary, flex: '1 1 150px', textAlign: 'right' } }, '只填入输入框 / 复制，不会自动发送'),
    ),
  )
}

function GlossaryView(props: { entry: GlossaryEntry | undefined; onSelect: (term: string) => void; onBack: () => void }): React.ReactElement {
  if (props.entry === undefined) {
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 9 } },
      React.createElement('div', { style: { fontSize: 11.5, color: color.textSecondary } }, `术语表共 ${GUIDE_GLOSSARY.length} 条：先看一句话，再点开看完整解释。`),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 } },
        ...GUIDE_GLOSSARY.map(term => React.createElement('button', {
          key: term.term,
          type: 'button',
          className: 'era-card era-card-interactive',
          onClick: () => { props.onSelect(term.term) },
          style: { padding: '10px 12px' },
        },
          React.createElement('div', { style: { fontWeight: 600, fontSize: 12.5, marginBottom: 3 } },
            term.term,
            term.aliases !== undefined && term.aliases.length > 0
              ? React.createElement('span', { style: { fontWeight: 400, color: color.textTertiary, fontSize: 10.5, marginLeft: 6 } }, `又称：${term.aliases.join('、')}`)
              : null,
          ),
          React.createElement('div', { style: { color: color.textSecondary, fontSize: 11.5, lineHeight: 1.5 } }, term.short),
        )),
      ),
    )
  }
  const entry = props.entry
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    React.createElement(EraButton, { variant: 'ghost', onClick: props.onBack, style: { height: 26, fontSize: 11, alignSelf: 'flex-start' } },
      React.createElement(Icon, { name: 'arrowLeft', size: 13 }), '返回术语表',
    ),
    React.createElement('h3', { style: { margin: 0, fontSize: 20, fontWeight: 650 } }, entry.term),
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12.5 } }, entry.short),
    React.createElement('div', { className: 'era-prose' }, React.createElement(EraMarkdown, { text: entry.body })),
    entry.seeAlso !== undefined && entry.seeAlso.length > 0
      ? React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } },
        React.createElement('span', { style: { fontSize: 11, color: color.textTertiary } }, '另见'),
        ...entry.seeAlso.map(also => React.createElement('button', {
          key: also,
          type: 'button',
          className: 'era-chip',
          onClick: () => { props.onSelect(also) },
        }, also)),
      )
      : null,
  )
}

function ManualView(props: { onOpenArticle: (id: string) => void; onAsk: (text: string) => void }): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    React.createElement('div', { style: { fontSize: 11.5, color: color.textSecondary, lineHeight: 1.6 } },
      '手册导读：按主题把 era_reference 里的常用指令串起来。先读相关文章，再让 AI 查具体指令。',
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 9 } },
      ...GUIDE_MANUAL_GROUPS.map(group => React.createElement('div', { key: group.id, className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 7, padding: 12 } },
        React.createElement('div', { style: { fontWeight: 600, fontSize: 13 } }, group.title),
        React.createElement('div', { style: { color: color.textSecondary, fontSize: 11.5, lineHeight: 1.6 } }, group.whatYouLearn),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 4 } },
          ...group.queries.map(query => React.createElement('span', { key: query, className: 'era-badge' }, query)),
        ),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' } },
          React.createElement(EraButton, { onClick: () => { props.onOpenArticle(group.articleId) }, style: { height: 25, fontSize: 11 } }, '读相关文章'),
          React.createElement(EraButton, {
            onClick: () => { props.onAsk(`请用 era_search_reference 查这些指令并用白话逐个解释：${group.queries.join('、')}；先不要修改任何文件。`) },
            style: { height: 25, fontSize: 11 },
          }, '让 AI 查手册'),
        ),
      )),
    ),
  )
}

function KnowledgeView(props: { onAsk: (text: string) => void }): React.ReactElement {
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    React.createElement('div', { style: { fontSize: 11.5, color: color.textSecondary, lineHeight: 1.6 } },
      '知识白话：把内嵌的 8 条纪律 / 机制知识翻译成人话。完整条目可让 AI 用 era_knowledge 读取。',
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 9 } },
      ...GUIDE_KNOWLEDGE_PLAIN.map(card => React.createElement('div', { key: card.knowledgeId, className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 6, padding: 12 } },
        React.createElement('div', { style: { fontWeight: 600, fontSize: 13, lineHeight: 1.4 } }, card.title),
        React.createElement('div', { style: { fontSize: 12.5, lineHeight: 1.6, color: color.textPrimary } }, card.oneLiner),
        React.createElement('div', { style: { fontSize: 11, color: color.textSecondary, lineHeight: 1.55 } }, `为什么重要：${card.whyItMatters}`),
        React.createElement('div', { style: { fontSize: 11, color: color.textSecondary, lineHeight: 1.55 } }, `什么时候问 AI：${card.whenToAskAI}`),
        React.createElement(EraButton, {
          onClick: () => { props.onAsk(`请用 era_knowledge 读取「${card.knowledgeId}」，再用白话一步步讲给我听，先不要修改任何文件。`) },
          style: { height: 25, fontSize: 11, alignSelf: 'flex-start', marginTop: 'auto' },
        }, '让 AI 展开讲这条'),
      )),
    ),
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
    React.createElement('div', { style: { fontSize: 11.5, color: color.textSecondary, lineHeight: 1.6 } },
      '功能导览：对照当前 dsh 界面，告诉你每个入口在哪、点了会怎样。',
    ),
    ...groups.map(group => React.createElement('div', { key: group.title, style: { display: 'flex', flexDirection: 'column', gap: 7 } },
      React.createElement('div', { className: 'era-section-title' }, group.title),
      ...group.items.map(item => React.createElement('div', { key: item.id, className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 12px' } },
        React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.55 } }, React.createElement('strong', { style: { color: color.textPrimary } }, '在哪：'), item.where),
        React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.55 } }, React.createElement('strong', { style: { color: color.textPrimary } }, '点了会怎样：'), item.how),
        React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.55, color: color.textSecondary } }, React.createElement('strong', null, '小提示：'), item.tip),
        React.createElement('div', { style: { fontSize: 10.5, color: color.textTertiary } }, `核验：${item.verified}`),
      )),
    )),
  )
}

function SearchResults(props: { hits: GuideSearchHit[]; query: string; onHit: (hit: GuideSearchHit) => void; onClear: () => void; onSuggest: (word: string) => void }): React.ReactElement {
  const kindLabel: Record<GuideSearchHit['kind'], string> = {
    article: '文章',
    glossary: '术语',
    knowledge: '知识白话',
    manual: '手册',
    tour: '导览',
  }
  return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 9 } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      React.createElement('span', { style: { fontSize: 12, color: color.textSecondary } }, `搜索「${props.query}」命中 ${props.hits.length} 条`),
      React.createElement(EraButton, { variant: 'ghost', onClick: props.onClear, style: { height: 24, fontSize: 11 } }, '清除搜索'),
    ),
    props.hits.length === 0
      ? React.createElement('div', { className: 'era-card', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: 12, fontSize: 12, color: color.textSecondary } },
        '没有找到。试试这些词：',
        ...['乱码', '口上', '更新', '备份', '选模式'].map(word => React.createElement('button', {
          key: word,
          type: 'button',
          className: 'era-chip',
          onClick: () => { props.onSuggest(word) },
        }, word)),
      )
      : React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        ...props.hits.map((hit, index) => React.createElement('button', {
          key: `${hit.kind}:${hit.id}:${index}`,
          type: 'button',
          className: 'era-card era-card-interactive',
          onClick: () => { props.onHit(hit) },
          style: { padding: '10px 12px' },
        },
          React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3, flexWrap: 'wrap' } },
            React.createElement('span', { className: 'era-badge', style: { color: color.accent, background: color.accentSoft } }, kindLabel[hit.kind]),
            React.createElement('span', { style: { fontWeight: 600, fontSize: 13 } }, hit.title),
            React.createElement('span', { style: { fontSize: 10.5, color: color.textTertiary } }, hit.id),
          ),
          React.createElement('div', { style: { fontSize: 11.5, color: color.textSecondary, lineHeight: 1.55 } }, hit.snippet),
        )),
      ),
  )
}

function SuggestedSearchChips(props: { onSelect: (word: string) => void }): React.ReactElement {
  const words = ['乱码', '口上', '更新', '备份', '选模式', '审批']
  return React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' } },
    React.createElement('span', { style: { fontSize: 11, color: color.textTertiary } }, '常见搜索'),
    ...words.map(word => React.createElement('button', {
      key: word,
      type: 'button',
      className: 'era-chip',
      onClick: () => { props.onSelect(word) },
    }, word)),
  )
}

function GuideLibrary(props: { onPrompt: (text: string) => void; onCopy: (text: string) => void }): React.ReactElement {
  const [tab, setTab] = React.useState<GuideTab>('articles')
  const [category, setCategory] = React.useState<GuideCategory | 'all'>('all')
  const [articleId, setArticleId] = React.useState<string | undefined>(undefined)
  const [term, setTerm] = React.useState<string | undefined>(undefined)
  const [query, setQuery] = React.useState('')

  const trimmedQuery = query.trim()
  const hits = trimmedQuery === '' ? [] : searchGuide(query, GUIDE_DATA, 20)
  const selectedArticle = articleId !== undefined ? GUIDE_ARTICLES_BY_ID[articleId] : undefined
  const articles = category === 'all' ? GUIDE_ARTICLES : GUIDE_ARTICLES.filter(article => article.category === category)
  const selectedTerm = term !== undefined ? GUIDE_GLOSSARY.find(entry => entry.term === term) : undefined

  const openArticle = (id: string): void => {
    if (GUIDE_ARTICLES_BY_ID[id] === undefined) return
    setTab('articles')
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
      setTab('glossary')
      setQuery('')
      return
    }
    if (hit.kind === 'knowledge') { setTab('knowledge'); setQuery(''); return }
    if (hit.kind === 'manual') { setTab('manual'); setQuery(''); return }
    if (hit.kind === 'tour') { setTab('tour'); setQuery(''); return }
    setQuery(hit.id)
  }

  const renderArticles = (): ReactNode => {
    if (selectedArticle !== undefined) {
      return React.createElement(ArticleReader, {
        article: selectedArticle,
        onBack: () => { setArticleId(undefined) },
        onOpenArticle: openArticle,
        onExplain: (title) => { props.onPrompt(buildExplainPrompt(title)) },
        onCopy: props.onCopy,
      })
    }
    const quickStarts: ReadonlyArray<{ id: string; kicker: string; title: string }> = [
      { id: 'what-is-era-harness', kicker: '推荐', title: '第一次用：先读这篇' },
      { id: 'kojo-what-and-where', kicker: '口上线', title: '口上是什么、放在哪' },
      { id: 'project-structure', kicker: '本体线', title: '先认识工程结构' },
    ]
    return React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 } },
        ...quickStarts.map((quick, index) => React.createElement('button', {
          key: quick.id,
          type: 'button',
          className: 'era-card era-card-interactive',
          onClick: () => { openArticle(quick.id) },
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: '10px 12px',
            borderColor: index === 0 ? color.accent : undefined,
            background: index === 0 ? color.accentSoft : undefined,
          },
        },
          React.createElement('span', { style: { fontSize: 10, fontWeight: 700, color: index === 0 ? color.accent : color.textTertiary, letterSpacing: '0.05em' } }, quick.kicker),
          React.createElement('span', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: 1.4 } }, quick.title),
        )),
      ),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' } },
        React.createElement('button', {
          type: 'button',
          className: 'era-chip',
          'data-active': category === 'all',
          onClick: () => { setCategory('all'); setArticleId(undefined) },
        }, '全部', React.createElement('span', { className: 'era-chip-count' }, String(GUIDE_ARTICLES.length))),
        ...GUIDE_CATEGORIES.map(meta => React.createElement('button', {
          key: meta.id,
          type: 'button',
          className: 'era-chip',
          'data-active': category === meta.id,
          onClick: () => { setCategory(meta.id); setArticleId(undefined) },
        }, meta.title, React.createElement('span', { className: 'era-chip-count' }, String(GUIDE_ARTICLES.filter(article => article.category === meta.id).length)))),
      ),
      React.createElement(SuggestedSearchChips, { onSelect: (word) => { setQuery(word) } }),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 } },
        ...articles.map(article => React.createElement(ArticleCard, {
          key: article.id,
          article,
          onOpen: () => { setArticleId(article.id) },
        })),
      ),
    )
  }

  const renderTab = (): ReactNode => {
    if (tab === 'articles') return renderArticles()
    if (tab === 'glossary') {
      return React.createElement(GlossaryView, {
        entry: selectedTerm,
        onSelect: (next) => { setTerm(next) },
        onBack: () => { setTerm(undefined) },
      })
    }
    if (tab === 'manual') return React.createElement(ManualView, { onOpenArticle: openArticle, onAsk: props.onPrompt })
    if (tab === 'knowledge') return React.createElement(KnowledgeView, { onAsk: props.onPrompt })
    return React.createElement(TourView)
  }

  return React.createElement(React.Fragment, null,
    React.createElement(PageHeader, {
      icon: 'book',
      eyebrow: '上手指南',
      title: '先读懂，再动手',
      description: `${GUIDE_ARTICLES.length} 篇原创文章、术语表、手册导读与功能导览；内容全部离线内置，搜索后可直接把提示词填进输入框。`,
      badge: '离线 · 只填不发',
    }),
    React.createElement('div', { className: 'era-subtabs', role: 'tablist', 'aria-label': '指南子分类' },
      ...GUIDE_TABS.map(item => React.createElement('button', {
        key: item.id,
        type: 'button',
        role: 'tab',
        'aria-selected': tab === item.id,
        className: 'era-subtab',
        'data-active': tab === item.id,
        onClick: () => { setTab(item.id); setQuery(''); if (item.id === 'glossary') setTerm(undefined) },
      }, item.label, React.createElement('span', { className: 'era-subtab-count' }, String(item.count)))),
    ),
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      React.createElement('div', { style: { position: 'relative', flex: 1, minWidth: 0 } },
        React.createElement('span', { style: { position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: color.textTertiary, display: 'flex', pointerEvents: 'none' } },
          React.createElement(Icon, { name: 'search', size: 14 }),
        ),
        React.createElement(EraInput, {
          value: query,
          onChange: (value: string) => { setQuery(value) },
          placeholder: '搜索文章 / 术语 / 功能导览…（例如：乱码、口上、备份）',
          style: { flex: 1, minWidth: 0, paddingLeft: 31 },
          'aria-label': '搜索上手指南',
        }),
      ),
      query !== ''
        ? React.createElement(EraButton, { variant: 'ghost', onClick: () => { setQuery('') }, style: { height: 28, fontSize: 11 } }, '清除')
        : null,
    ),
    trimmedQuery !== ''
      ? React.createElement(SearchResults, {
        hits,
        query: trimmedQuery,
        onHit: handleHit,
        onClear: () => { setQuery('') },
        onSuggest: (word) => { setQuery(word) },
      })
      : renderTab(),
  )
}

// ── Peer panels (KB / Memory / Update) ──────────────────────────────────────

function KnowledgeBasePage(props: { onPrompt: (text: string) => void; onCopy: (text: string) => void }): React.ReactElement {
  const structure = [
    '<工作区>/.era-harness/knowledge/<slug>/',
    '  ├─ kb.json      # 名称、索引文件、分片、启用状态',
    '  ├─ index.md     # 注入用的索引摘要',
    '  └─ *.md         # 分片内容（按需用 era_kb_read 读取）',
  ].join('\n')
  return React.createElement(React.Fragment, null,
    React.createElement(PageHeader, {
      icon: 'kb',
      eyebrow: '大工程 · 专属知识库',
      title: '专属知识库',
      description: '把本工程的设定、命名约定与踩坑记录整理成 Markdown，让 AI 在 Era 会话里按需查阅；它和上手指南、全局记忆、游戏更新是并列能力。',
      badge: '工程私有 · 工作区存储',
    }),
    React.createElement('div', { className: 'era-steps' },
      React.createElement(StepCard, { index: '1', title: '建骨架' }, '调用 ', inlineCode('era_kb_scaffold'), ' 生成 kb.json、index.md 与分片目录。'),
      React.createElement(StepCard, { index: '2', title: '填内容' }, '把设定、命名约定、常见坑写成 Markdown；每条注明出处，拿不准标「未确认」。'),
      React.createElement(StepCard, { index: '3', title: '对话引用' }, 'Era 会话自动注入 ≤4KB 索引摘要（标注「参考不是铁律」），AI 按需调用 ', inlineCode('era_kb_read'), '。'),
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 9 } },
      React.createElement(PromptActionCard, {
        icon: 'plus',
        title: '新建知识库',
        desc: '从一个明确的库名开始：先建骨架，再由 AI 读工作区文件整理 index.md 与分片。',
        buttonLabel: '填入新建模板',
        primary: true,
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.kbCreate) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.kbCreate) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'list',
        title: '查看已有知识库',
        desc: '列出工作区下的所有知识库、启用状态与摘要；适合上手前先确认有没有建过。',
        buttonLabel: '列出我的知识库',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.kbList) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.kbList) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'spark',
        title: '带知识库提问',
        desc: '先读 kb-list / kb-read 再回答与当前工程强相关的问题，引用时标明来源。',
        buttonLabel: '带知识库提问',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.kbAsk) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.kbAsk) },
      }),
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 9 } },
      React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 7, padding: 12 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '边界与安全'),
        React.createElement(InfoBullet, { icon: 'folder' }, '存放位置：', inlineCode('<工作区>/.era-harness/knowledge/<slug>/'), '，随工作区走。'),
        React.createElement(InfoBullet, { icon: 'shield' }, '链接防护：.era-harness 或 knowledge 是符号链接 / 文件时直接拒绝，不越界读取。'),
        React.createElement(InfoBullet, { icon: 'clock' }, '注入上限：只注入已启用库的索引摘要（≤4KB），不会把整库塞进提示词。'),
        React.createElement(InfoBullet, { icon: 'edit' }, '手动可改：也可以自己编辑 Markdown，AI 只按需读取，不覆盖你的内容。'),
      ),
      React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '目录结构'),
        React.createElement('pre', { className: 'era-code-block' }, structure),
      ),
    ),
    React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
      React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600, flex: 1 } }, '可直接复制的提示词模板'),
        React.createElement(EraButton, { variant: 'ghost', onClick: () => { props.onCopy(PANEL_PROMPTS.kbCreate) }, style: { height: 25, fontSize: 11 } },
          React.createElement(Icon, { name: 'copy', size: 13 }), '复制',
        ),
      ),
      React.createElement('pre', { className: 'era-code-block' }, PANEL_PROMPTS.kbCreate),
    ),
  )
}

function MemoryPage(props: { onPrompt: (text: string) => void; onCopy: (text: string) => void }): React.ReactElement {
  return React.createElement(React.Fragment, null,
    React.createElement(PageHeader, {
      icon: 'memory',
      eyebrow: '大工程 · 全局记忆',
      title: '全局记忆',
      description: '跨项目的小型长期笔记：记住你的偏好与约定，Era 会话自动带上一份；最多 50 条、每条 200 字，不适合放长文档或密钥。',
      badge: '跨会话 · 50 条 · 200 字',
    }),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 9 } },
      React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 6, padding: 12 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600, color: color.success } }, '适合记'),
        React.createElement(InfoBullet, { icon: 'check', tone: color.success }, '你的称呼、语气与回复风格偏好'),
        React.createElement(InfoBullet, { icon: 'check', tone: color.success }, '常用命令、目录命名与工作流约定'),
        React.createElement(InfoBullet, { icon: 'check', tone: color.success }, '「先只读」「改前先 dryRun」这类协作习惯'),
      ),
      React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 6, padding: 12 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600, color: color.error } }, '不适合记'),
        React.createElement(InfoBullet, { icon: 'shield', tone: color.error }, '密钥、token、密码或任何凭据'),
        React.createElement(InfoBullet, { icon: 'shield', tone: color.error }, '长文档、整段设定或游戏原文'),
        React.createElement(InfoBullet, { icon: 'shield', tone: color.error }, '一次性上下文、临时任务细节'),
      ),
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 9 } },
      React.createElement(PromptActionCard, {
        icon: 'list',
        title: '查看全部记忆',
        desc: '让 AI 调 era_memory list，一次看清当前记住的条目与编号。',
        buttonLabel: '列出记忆',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.memoryList) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.memoryList) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'plus',
        title: '记住一条',
        desc: '写入一条偏好或约定（≤200 字）；同内容会自动去重。',
        buttonLabel: '记住一条',
        primary: true,
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.memoryAdd) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.memoryAdd) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'edit',
        title: '修改一条',
        desc: '先列出条目，再指定原内容与修改后的内容，避免误改。',
        buttonLabel: '修改记忆',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.memoryUpdate) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.memoryUpdate) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'trash',
        title: '忘掉一条',
        desc: '先列出再指定要删除的条目；请求会先确认再删。',
        buttonLabel: '删掉一条',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.memoryRemove) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.memoryRemove) },
      }),
    ),
    React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
      React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '存储与注入'),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
        React.createElement('span', { className: 'era-badge' }, '文件位置'),
        inlineCode('DSH_HOME/era-harness/global-memory.json'),
        React.createElement('span', { className: 'era-badge' }, '注入 ≤4KB'),
        React.createElement('span', { className: 'era-badge' }, '仅 Era 会话'),
      ),
      React.createElement(InfoBullet, { icon: 'shield' }, '配置项 globalMemory 设为 false 时，不注册提示段，era_memory 返回 ERA_MEMORY_DISABLED。'),
      React.createElement(InfoBullet, { icon: 'clock' }, '记忆文件损坏时会自动备份为 .corrupt-<时间戳> 并重建为空记忆，不静默丢文件。'),
    ),
  )
}

function UpdatePage(props: { onPrompt: (text: string) => void; onCopy: (text: string) => void }): React.ReactElement {
  return React.createElement(React.Fragment, null,
    React.createElement(PageHeader, {
      icon: 'update',
      eyebrow: '大工程 · 游戏更新',
      title: '游戏更新（一键更新 eraTW）',
      description: '先只读检查、看计划与冲突，再由你在审批里确认应用；写盘前自动备份，随时可以回滚。本页不直接写盘，只负责把提示词填进输入框。',
      badge: 'GitGud develop · 本地源可选',
    }),
    React.createElement('div', { className: 'era-steps' },
      React.createElement(StepCard, { index: '1', title: '检查（只读）' }, 'era_update_check 拉取源（默认 GitGud archive.tar.gz）并对比基线，给出新增 / 更新 / 删除 / 冲突与 planHash。'),
      React.createElement(StepCard, { index: '2', title: '应用（先备份）' }, 'era_update_apply 始终弹审批；先在 _备份/update_backup_* 留 manifest 与文件副本，再逐文件原子写。'),
      React.createElement(StepCard, { index: '3', title: '回滚（可撤销）' }, 'era_update_rollback 按 manifest 还原被覆盖 / 删除 / 新增的文件与旧 state；失败也可手动拷回。'),
    ),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 9 } },
      React.createElement(PromptActionCard, {
        icon: 'download',
        title: '检查更新（GitGud）',
        desc: '只读检查开发线更新；不写文件、不改备份，只返回计划摘要与冲突。',
        buttonLabel: '填入：检查更新（只读）',
        primary: true,
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.updateCheck) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.updateCheck) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'folder',
        title: '从本地目录 / 压缩包检查',
        desc: '离线场景：本地目录或 .tar.gz/.tgz 作为更新源；.zip 请先解压。',
        buttonLabel: '填入：本地源检查',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.updateLocal) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.updateLocal) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'check',
        title: '应用更新 / 处理冲突',
        desc: '带着 planHash 应用；有冲突时逐条给 resolutions（mine 保留本地 / theirs 用社区版）。',
        buttonLabel: '填入：应用更新',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.updateApply) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.updateApply) },
      }),
      React.createElement(PromptActionCard, {
        icon: 'undo',
        title: '回滚最近一次更新',
        desc: '先用 dryRun 看会还原哪些文件，确认后再真正撤销；所有改动可逆。',
        buttonLabel: '填入：回滚最近更新',
        onPrompt: () => { props.onPrompt(PANEL_PROMPTS.updateRollback) },
        onCopy: () => { props.onCopy(PANEL_PROMPTS.updateRollback) },
      }),
    ),
    React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 7, padding: 12 } },
      React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '边界与安全'),
      React.createElement(InfoBullet, { icon: 'shield' }, '审批：非 dryRun 的 apply / rollback 即使「权限全开」也强制弹审批；dryRun 与 check 不弹。'),
      React.createElement(InfoBullet, { icon: 'folder' }, '备份：', inlineCode('<gameRoot>/_备份/update_backup_<YYYYMMDD>_<HHmm>_<branch><版本>/'), '，含 manifest.json、state-before.json 与 files/。'),
      React.createElement(InfoBullet, { icon: 'shield' }, '不触碰：sav/、debug/、_备份/、.era-harness/、.git/ 受保护；拒绝 ..、绝对路径、盘符、UNC 与符号链接逃逸。'),
      React.createElement(InfoBullet, { icon: 'clock' }, '锁：apply / rollback 在读取状态或挑选备份前先拿 update.lock，并发操作会得到可读的 ERA_UPDATE_LOCKED。'),
      React.createElement(InfoBullet, { icon: 'folder' }, '源格式：支持本地目录与 .tar.gz / .tgz；.zip 会报可读错误并提示先解压。'),
    ),
    React.createElement('div', { className: 'era-card', style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
      React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        React.createElement('div', { style: { fontSize: 12.5, fontWeight: 600, flex: 1 } }, '应用更新提示词模板'),
        React.createElement(EraButton, { variant: 'ghost', onClick: () => { props.onCopy(PANEL_PROMPTS.updateApply) }, style: { height: 25, fontSize: 11 } },
          React.createElement(Icon, { name: 'copy', size: 13 }), '复制',
        ),
      ),
      React.createElement('pre', { className: 'era-code-block' }, PANEL_PROMPTS.updateApply),
    ),
  )
}

// ── Workspace shell ─────────────────────────────────────────────────────────

function GuidePageInner(props: Record<string, unknown>): React.ReactElement {
  const presetInfo = presetInfoOf(readSessionPreset(props))
  const workspace = readWorkspace(props)
  const draftState = useDraftState(props)
  const [section, setSection] = React.useState<Section>('overview')
  const [notice, setNotice] = React.useState('')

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

  const reopen = (): void => {
    reopenOnboarding()
    setNotice('已打开新手引导（关闭不会重置完成状态）。')
  }

  const navigate = (next: Section): void => {
    setSection(next)
    setNotice('')
  }

  const currentMeta = SECTIONS.find(item => item.id === section) ?? SECTIONS[0]!

  return React.createElement('div', {
    'data-era-guide-page': 'true',
    'data-era-section': section,
    className: 'era-ui era-workspace',
  },
    // Header
    React.createElement('div', { className: 'era-workspace-head' },
      React.createElement('div', { className: 'era-brand-mark', 'aria-hidden': 'true' }, 'E'),
      React.createElement('div', { style: { flex: 1, minWidth: 0 } },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' } },
          React.createElement('h1', { style: { margin: 0, fontSize: 16, lineHeight: 1.3, fontWeight: 700 } }, 'Era 工作台'),
          React.createElement('span', { className: 'era-badge', style: { background: color.accentSoft, color: color.accent } }, '离线 · 只填不发'),
        ),
        React.createElement('div', { style: { marginTop: 2, fontSize: 10.5, color: color.textTertiary } },
          `${currentMeta.label} · 指南 / 专属知识库 / 全局记忆 / 游戏更新`,
        ),
      ),
      React.createElement(EraButton, {
        variant: 'ghost',
        onClick: reopen,
        style: { height: 26, fontSize: 11 },
        'data-era-action': 'reopen-onboarding',
      }, React.createElement(Icon, { name: 'refresh', size: 13 }), '新手引导'),
    ),
    // Status strip
    React.createElement('div', { className: 'era-status-strip', 'data-era-guide-status': 'true' },
      React.createElement('span', { className: 'era-status-chip', 'data-tone': 'accent' },
        React.createElement('span', { className: 'era-status-dot' }),
        React.createElement('strong', null, presetInfo?.label ?? '未识别模式'),
      ),
      React.createElement('span', { className: 'era-status-chip' }, '身份 ', React.createElement('strong', null, presetInfo?.identity ?? '未知')),
      React.createElement('span', { className: 'era-status-chip' }, '审批 ', React.createElement('strong', null, presetInfo?.approval ?? '未知')),
      React.createElement('span', {
        className: 'era-status-chip',
        title: workspace !== '' ? workspace : undefined,
        style: { marginLeft: 'auto', maxWidth: '48%', overflow: 'hidden' },
      },
        React.createElement('span', { style: { flex: 'none' } }, '工作区 '),
        React.createElement('strong', { style: { fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' } }, workspace !== '' ? workspace : '看会话顶部选择器'),
      ),
    ),
    // Body
    React.createElement('div', { className: 'era-workspace-body' },
      React.createElement('nav', { className: 'era-workspace-nav era-scroll', 'aria-label': 'Era 工作台导航' },
        React.createElement('div', { className: 'era-nav-label' }, '工作台'),
        ...SECTIONS.map(item => React.createElement('button', {
          key: item.id,
          type: 'button',
          className: 'era-nav-item',
          'data-active': section === item.id,
          'data-era-nav': item.id,
          'aria-current': section === item.id ? 'page' : undefined,
          onClick: () => { navigate(item.id) },
        },
          React.createElement('span', { className: 'era-nav-icon' }, React.createElement(Icon, { name: item.icon, size: 15 })),
          React.createElement('span', { className: 'era-nav-text' },
            React.createElement('span', { className: 'era-nav-title' }, item.label),
            React.createElement('span', { className: 'era-nav-sub' }, item.sub),
          ),
        )),
        React.createElement('div', { style: { flex: 1 } }),
        React.createElement('div', { className: 'era-nav-note' },
          '提示词只会填入输入框或复制，不会自动发送；写盘与更新始终先走审批。',
        ),
      ),
      React.createElement('div', { 'data-era-guide-content': 'true', className: 'era-workspace-content era-scroll' },
        section === 'overview'
          ? React.createElement(OverviewPage, { presetInfo, workspace, onNavigate: navigate, onReopen: reopen })
          : section === 'guide'
            ? React.createElement(GuideLibrary, { onPrompt: fillPrompt, onCopy: copyPrompt })
            : section === 'kb'
              ? React.createElement(KnowledgeBasePage, { onPrompt: fillPrompt, onCopy: copyPrompt })
              : section === 'memory'
                ? React.createElement(MemoryPage, { onPrompt: fillPrompt, onCopy: copyPrompt })
                : React.createElement(UpdatePage, { onPrompt: fillPrompt, onCopy: copyPrompt }),
      ),
    ),
    // Toast
    notice !== ''
      ? React.createElement('div', { className: 'era-toast-floating', role: 'status', 'aria-live': 'polite' },
        React.createElement('span', { className: 'era-toast-dot' }),
        React.createElement('span', { style: { minWidth: 0 } }, notice),
        React.createElement('button', {
          type: 'button',
          className: 'era-toast-close',
          'aria-label': '关闭提示',
          onClick: () => { setNotice('') },
        }, '×'),
      )
      : null,
  )
}

export function GuidePage(props: Record<string, unknown>): React.ReactElement | null {
  const preset = readSessionPreset(props)
  if (preset === undefined || !ERA_PRESET_IDS.includes(preset as never)) return null
  return React.createElement(GuidePageInner, props)
}