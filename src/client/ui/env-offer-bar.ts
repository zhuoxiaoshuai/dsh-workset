/**
 * 会话输入框上方的环境确认条（`conversation.input.dock`）。
 *
 * Host 在 `tools/pre-execute` 里首次遇到需要外部环境的调用时会挂起等待；
 * 这里用长轮询（GET env-offer?wait=6000）接住 offer，提供四个动作：
 * 确认并继续 / 去设置（跳到预设页，保存后自动放行）/ 手动输入 / 跳过。
 * 卡片非模态、可关闭；每会话只自动提示一次由 Host 频控记录保证。
 */
import { createElement as h, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import { validateFieldValues, type WorksetFieldDeclaration, type WorksetFieldValue } from '../../workset/entries.ts'
import type { EnvOfferView } from '../../workset/env-offer.ts'
import { getJson, HostRequestError, postJson, WorksetTheme } from '../host.ts'
import { requestWorksetOpen } from '../workset-view.ts'
import { Button, Text } from './controls.ts'
import { FieldControls } from './field-controls.ts'
import { Icon } from './primitives.ts'

const POLL_WAIT_MS = 6000
const OFFER_POLL_DELAY_MS = 1500
const FAILURE_RETRY_MS = 2000

type OfferAction = 'continue' | 'skip' | 'jump' | 'manual'

const selectStyle: CSSProperties = {
  height: 28,
  maxWidth: 200,
  padding: '0 6px',
  borderRadius: 'var(--ws-radius-md, 8px)',
  border: '0.5px solid var(--ws-border)',
  background: 'var(--ws-surface-page)',
  color: 'var(--ws-text-primary)',
  fontSize: 12,
  fontFamily: 'inherit',
}

function defaultsOf(fields: readonly WorksetFieldDeclaration[]): Record<string, WorksetFieldValue> {
  const values: Record<string, WorksetFieldValue> = {}
  for (const field of fields) {
    if (field.default !== undefined) values[field.key] = field.default
  }
  return values
}

function environmentLabel(environment: { readonly id: string; readonly displayName?: string }): string {
  return environment.displayName ?? environment.id
}

export function EnvOfferBar(props: { readonly sessionId?: string }): ReactElement | null {
  const sid = props.sessionId ?? ''
  const [offer, setOffer] = useState<EnvOfferView | null>(null)
  const [busy, setBusy] = useState<OfferAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hintText, setHintText] = useState<string | null>(null)
  const [mode, setMode] = useState<'actions' | 'manual'>('actions')
  const [selectedEnvId, setSelectedEnvId] = useState('')
  const [manualValues, setManualValues] = useState<Record<string, WorksetFieldValue>>({})
  const [manualHint, setManualHint] = useState('')
  const activeOfferId = useRef<string | undefined>(undefined)

  // 长轮询：没有 offer 时挂起等待；有 offer 时每 1.5s 续期 watcher 并检查是否已被别处处理/超时。
  useEffect(() => {
    if (sid === '') return
    let disposed = false
    let controller: AbortController | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (delay: number, waitMs: number): void => {
      if (disposed) return
      timer = setTimeout(() => { void poll(waitMs) }, delay)
    }
    const poll = async (waitMs: number): Promise<void> => {
      if (disposed) return
      controller = new AbortController()
      try {
        const payload = await getJson<{ readonly offer: EnvOfferView | null }>(
          `/plugins/workset/env-offer?sessionId=${encodeURIComponent(sid)}&wait=${waitMs}`,
          controller.signal,
        )
        if (disposed) return
        setOffer(payload.offer)
        if (payload.offer === null) schedule(0, POLL_WAIT_MS)
        else schedule(OFFER_POLL_DELAY_MS, 0)
      } catch (err) {
        if (disposed) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        schedule(FAILURE_RETRY_MS, waitMs > 0 ? POLL_WAIT_MS : 0)
      }
    }
    void poll(POLL_WAIT_MS)
    return () => {
      disposed = true
      controller?.abort()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [sid])

  // 新 offer 到来时重置表单状态；同一 offer 的轮询刷新不打断正在输入的内容。
  useEffect(() => {
    if (offer === null) {
      activeOfferId.current = undefined
      return
    }
    if (activeOfferId.current === offer.id) return
    activeOfferId.current = offer.id
    setSelectedEnvId(offer.environment.id)
    setManualValues(defaultsOf(offer.fields))
    setManualHint('')
    setMode('actions')
    setError(null)
    setHintText(null)
  }, [offer])

  const act = async (action: OfferAction, extra?: Record<string, unknown>): Promise<void> => {
    if (offer === null || busy !== null) return
    setBusy(action)
    setError(null)
    setHintText(null)
    try {
      const result = await postJson<{ readonly status: string; readonly plan?: unknown }>(
        '/plugins/workset/env-offer/decision',
        { sessionId: sid, offerId: offer.id, action, ...extra },
      )
      if (action === 'jump') {
        const opened = requestWorksetOpen(sid, 'confirm', {
          ...(offer.plugin === null ? {} : { focusPlugin: offer.plugin }),
          fromOffer: true,
        })
        setBusy(null)
        if (!opened) {
          setHintText('未能自动切到「工作集」页签，请点顶部「工作集」或「…」菜单继续设置。')
        }
        return
      }
      setOffer(null)
      setMode('actions')
      setError(null)
      setBusy(null)
      void result
    } catch (err) {
      const stale = err instanceof HostRequestError && (err.code === 'OFFER_STALE' || err.code === 'http-409')
      if (stale) {
        setOffer(null)
        setMode('actions')
        setError(null)
        setBusy(null)
        return
      }
      setError(err instanceof HostRequestError ? err.message : err instanceof Error ? err.message : '操作失败')
      setBusy(null)
    }
  }

  const submitManual = (): void => {
    if (offer === null) return
    const checked = validateFieldValues(offer.fields, manualValues)
    const issue = checked.issues[0]
    if (issue !== undefined) {
      setError(issue.message)
      return
    }
    void act('manual', {
      environment: { id: selectedEnvId, displayName: environmentLabel(offer.hosts.find(env => env.id === selectedEnvId) ?? offer.environment) },
      fields: checked.values,
      ...(manualHint.trim() === '' ? {} : { hint: manualHint }),
    })
  }

  const offerVisible = offer !== null
  useEffect(() => {
    if (!offerVisible) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      void act('skip')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (offer === null) return null

  const selectedEnv = offer.hosts.find(env => env.id === selectedEnvId) ?? offer.environment
  const title = offer.pluginLabel === null
    ? `AI 需要使用外部环境：${offer.tool}`
    : `AI 需要使用「${offer.pluginLabel}」：${offer.tool}`
  const busyNow = busy !== null

  const envRow = h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h(Text, { size: 12, tone: 'secondary' }, '执行环境'),
    offer.hosts.length <= 1
      ? h(Text, { size: 12 }, environmentLabel(selectedEnv))
      : h(
          'select',
          {
            'aria-label': '执行环境',
            style: selectStyle,
            value: selectedEnvId,
            disabled: busyNow,
            onChange: (event: { target: { value: string } }) => setSelectedEnvId(event.target.value),
          },
          ...offer.hosts.map(env => h('option', { key: env.id, value: env.id }, environmentLabel(env))),
        ),
  )

  const actionsRow = h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h(Button, {
      variant: 'primary',
      loading: busy === 'continue',
      disabled: busyNow,
      style: { height: 28, minWidth: 0, padding: '0 12px', fontSize: 12 },
      onClick: () => {
        void act('continue', {
          environment: { id: selectedEnvId, displayName: environmentLabel(selectedEnv) },
        })
      },
      children: '确认并继续',
    }),
    h(Button, {
      variant: 'secondary',
      loading: busy === 'jump',
      disabled: busyNow,
      style: { height: 28, minWidth: 0, padding: '0 10px', fontSize: 12 },
      onClick: () => { void act('jump') },
      children: '去设置',
    }),
    h(Button, {
      variant: 'secondary',
      disabled: busyNow,
      style: { height: 28, minWidth: 0, padding: '0 10px', fontSize: 12 },
      onClick: () => { setMode(mode === 'manual' ? 'actions' : 'manual'); setError(null) },
      children: mode === 'manual' ? '收起手动输入' : '手动输入',
    }),
    h('span', { style: { flex: 1, minWidth: 0 } }),
    h(Button, {
      variant: 'text',
      loading: busy === 'skip',
      disabled: busyNow,
      style: { height: 28, padding: '0 8px', fontSize: 12 },
      onClick: () => { void act('skip') },
      children: '跳过',
    }),
    h(Button, {
      variant: 'icon',
      label: '跳过本次环境确认',
      disabled: busyNow,
      style: { width: 24, height: 24 },
      onClick: () => { void act('skip') },
    }, h(Icon, { name: 'cross', size: 12 })),
  )

  const manualPanel = mode === 'manual'
    ? h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            paddingTop: 8,
            borderTop: '0.5px solid var(--ws-border)',
          },
        },
        offer.fields.length === 0
          ? null
          : h('div', {
              style: {
                maxHeight: 260,
                overflowY: 'auto',
                paddingRight: 2,
              },
            }, h(FieldControls, {
              fields: offer.fields,
              values: manualValues,
              disabled: busyNow,
              ...(offer.plugin === null ? {} : { plugin: offer.plugin }),
              onChange: (key: string, value: WorksetFieldValue | undefined) => {
                setManualValues(current => {
                  const next = { ...current }
                  if (value === undefined) delete next[key]
                  else next[key] = value
                  return next
                })
              },
            })),
        h(
          'label',
          { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          h(Text, { size: 12, weight: 500 }, '补充说明（可选）'),
          h(Text, { size: 11, tone: 'secondary' }, '只收业务参数；凭证请在插件自身设置中配置，不要在此输入密码或 Token。'),
          h('textarea', {
            className: 'ws-input ws-textarea',
            rows: 2,
            maxLength: offer.hintLimit,
            value: manualHint,
            disabled: busyNow,
            placeholder: '例如连接地址、账号用途或任务约束；请勿填写密码或 Token',
            style: { width: '100%', boxSizing: 'border-box', fontSize: 12 },
            onChange: (event: { target: { value: string } }) => setManualHint(String(event.target.value).slice(0, offer.hintLimit)),
          }),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h(Button, {
            variant: 'primary',
            loading: busy === 'manual',
            disabled: busyNow,
            style: { height: 28, minWidth: 0, padding: '0 12px', fontSize: 12 },
            onClick: submitManual,
            children: '保存并继续',
          }),
          h(Button, {
            variant: 'text',
            disabled: busyNow,
            style: { height: 28, padding: '0 8px', fontSize: 12 },
            onClick: () => { setMode('actions'); setError(null) },
            children: '返回',
          }),
        ),
      )
    : null

  return h(
    WorksetTheme,
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        width: '100%',
        boxSizing: 'border-box',
        padding: '10px 12px',
        border: '0.5px solid var(--ws-border)',
        borderRadius: 'var(--ws-radius-lg, 12px)',
        background: 'var(--ws-surface-panel)',
        color: 'var(--ws-text-primary)',
        textAlign: 'left',
      },
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h(Text, { size: 13, weight: 500 }, title),
      h('span', { style: { flex: 1, minWidth: 0 } }),
      h(Text, { size: 12, tone: 'secondary' }, '正在等待确认，选择后自动继续'),
    ),
    envRow,
    // 手动输入展开时隐藏顶部快捷动作，避免与表单提交按钮重名或绕过字段校验直接确认。
    mode === 'actions' ? actionsRow : null,
    manualPanel,
    error === null ? null : h('div', { role: 'alert' }, h(Text, { size: 12 }, error)),
    hintText === null ? null : h('div', { role: 'status' }, h(Text, { size: 12, tone: 'secondary' }, hintText)),
  )
}

/** 槽位 id：与 client/index.ts 注册保持一致，便于测试引用。 */
export const ENV_OFFER_SLOT_ID = 'workset-env-offer'