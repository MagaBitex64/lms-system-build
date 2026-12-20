'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { api, fetcher, getFileUrl } from '@/lib/api'
import { SUBJECT_NAMES, TYPE_NAMES, type Slot, type SubjectRule, type ContextBlock } from '@/lib/ent'
import { Button, Card, Spinner, ErrorState, Badge, DeletionConfirmModal, cx } from '@/components/ui'
import AuthImage from './auth-image'
import LatexText from '@/components/latex-text'
import EntAuthoringTools from './ent-authoring-tools'
import { useAuth } from '@/lib/auth'

type Option = { text: string; is_correct: boolean }
type Pair = { left_text: string; correct_option_position: number | null; right_text?: string }
type Question = { id: number; subject: string; position: number; prompt: string; question_type: string; difficulty: string | null; image_url: string; image_file_id: number | null; image_placement: 'before' | 'after' | 'marker'; image_width: number; image_alt: string; context_mode: 'shared' | 'addendum' | 'override'; context_override: string; explanation: string; context_text: string; options: Option[]; matching_pairs: Pair[] }
type EditorData = {
  items: Question[]; rules: Record<string, SubjectRule>;
  contexts: { subject: string; start_position: number; content: string }[];
  validation: { ready: boolean; issues: { subject: string; position: number | null; message: string }[]; question_count: number; max_score: number; duration_seconds: number }
  variant: { exam_mode: 'full' | 'single'; single_subject: string | null }
}
const inputClass = 'w-full rounded-xl border border-border bg-surface p-3 text-foreground'

export default function VariantEditor({ variantId, variants, onSelectVariant, onSaved, hideVariantSelect = false }: {
  variantId: number | null; variants: { id: number; title: string }[]; onSelectVariant: (id: number | null) => void; onSaved: () => void; hideVariantSelect?: boolean
}) {
  const { user } = useAuth()
  const { data, error, isLoading, mutate } = useSWR<EditorData>(variantId ? `/ent-trial/admin/variants/${variantId}/questions` : null, fetcher, { revalidateOnFocus: false })
  const [subject, setSubject] = useState('kaz_history')
  const [position, setPosition] = useState(0)
  const [questionSaving, setQuestionSaving] = useState(false)
  const [dirtySources, setDirtySources] = useState<Record<string, boolean>>({})
  const dirty = Object.values(dirtySources).some(Boolean)
  const setDirty = (value: boolean) => setDirtySources(prev => ({ ...prev, question: value }))
  const [pendingDelete, setPendingDelete] = useState<Question | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [actionError, setActionError] = useState('')
  useEffect(() => {
    if (data && !data.rules[subject]) { setSubject(Object.keys(data.rules)[0]); setPosition(0) }
  }, [data, subject])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function navigate(action: () => void, leavingSubject = true) {
    if (questionSaving) return
    if ((leavingSubject ? dirty : dirtySources.question) && !confirm('Сақталмаған өзгерістер бар. Оларды сақтамай шығасыз ба?')) return
    setDirtySources(prev => leavingSubject ? {} : { ...prev, question: false }); setActionError(''); action()
  }
  async function refresh() { await mutate(); onSaved() }
  async function remove(q: Question) {
    setDeleting(true); setActionError('')
    try { await api(`/ent-trial/admin/questions/${q.id}`, { method: 'DELETE' }); await refresh(); setPendingDelete(null) }
    catch (e) { setActionError((e as Error).message) }
    finally { setDeleting(false) }
  }
  const rule = data?.rules[subject]
  const slot = rule?.slots[position]
  const question = data?.items.find(q => q.subject === subject && q.position === position)
  const currentContext = data?.contexts.find(c => c.subject === subject && c.start_position === slot?.context_start)?.content.trim() ?? ''
  const contextWords = currentContext ? currentContext.split(/\s+/).length : 0
  const wordRange = rule?.contexts.find(c => c.start === slot?.context_start)?.word_range
  const contextReady = slot?.context_start === null || Boolean(currentContext && (!wordRange || (contextWords >= wordRange[0] && contextWords <= wordRange[1])))
  const extras = data?.items.filter(q => !data.rules[q.subject]?.slots[q.position] || data.items.find(x => x.subject === q.subject && x.position === q.position)?.id !== q.id) ?? []
  return <div className="space-y-5">
    <DeletionConfirmModal open={pendingDelete !== null} onClose={() => setPendingDelete(null)} onConfirm={() => { if (pendingDelete) void remove(pendingDelete) }} title="Сұрақты өшіру" description="Осы сұрақты өшіргіңіз келе ме? Қалған сұрақтардың нөмірлері өзгермейді." courseName={pendingDelete ? `№${pendingDelete.position + 1} · ${SUBJECT_NAMES[pendingDelete.subject] ?? pendingDelete.subject}` : ''} warning={actionError || undefined} isLoading={deleting} />
    {!hideVariantSelect && <label className="block space-y-2"><span className="text-sm font-semibold">Нұсқа</span>
      <select className={inputClass} value={variantId ?? ''} onChange={e => navigate(() => { onSelectVariant(Number(e.target.value) || null); setSubject('kaz_history'); setPosition(0) })}>
        <option value="">Нұсқаны таңдаңыз</option>{variants.map(v => <option key={v.id} value={v.id}>{v.title}</option>)}
      </select>
    </label>}
    {isLoading && <Spinner />}{error && <ErrorState message={error.message} />}{actionError && <ErrorState message={actionError} />}
    {data && <>
      {user?.role === "admin" && !dirty && <EntAuthoringTools variantId={variantId!} data={data} onSaved={async () => {await refresh();setPosition(0)}} />}
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3"><Badge tone={data.validation.ready ? 'success' : 'warning'}>{data.validation.ready ? 'Дайын' : 'Толықтыру қажет'}</Badge><h2 className="text-lg font-bold">{Object.entries(data.rules).reduce((count, [key, r]) => count + r.slots.filter(s => data.items.some(q => q.subject === key && q.position === s.position)).length, 0)} / {Object.values(data.rules).reduce((n, r) => n + r.slots.length, 0)} сұрақ</h2></div>
        <p className="text-sm text-muted">{Object.keys(data.rules).length} пән · {data.validation.max_score} балл · {Math.round(data.validation.duration_seconds / 60)} минут. Сұрақ түрі мен орны автоматты түрде бекітілген. Барлық талап орындалғаннан кейін ғана оқушыларға рұқсат беріледі.</p>
        {!data.validation.ready && <details><summary className="cursor-pointer font-medium text-warning-foreground">Толықтыру қажет: {data.validation.issues.length} ескерту</summary>
          <div className="mt-3 max-h-64 space-y-1 overflow-auto">{data.validation.issues.map((issue, i) => <button key={i} className="block text-left text-sm hover:underline" onClick={() => navigate(() => { if (data.rules[issue.subject]) { setSubject(issue.subject); setPosition(issue.position !== null && data.rules[issue.subject].slots[issue.position] ? issue.position : 0) } })}>
            {SUBJECT_NAMES[issue.subject] || issue.subject}{issue.position !== null ? ` №${issue.position + 1}` : ''}: {issue.message}
          </button>)}</div>
        </details>}
      </Card>
      <div className="flex flex-wrap gap-2">{Object.entries(data.rules).map(([key, r]) => <Button key={key} variant={subject === key ? 'primary' : 'secondary'} onClick={() => navigate(() => { setSubject(key); setPosition(0) })}>{r.label} · {data.items.filter(q => q.subject === key).length}/{r.slots.length}</Button>)}</div>
      {rule && <>
        <div className="grid gap-4 lg:grid-cols-2">{rule.contexts.map(block => <ContextEditor key={`${variantId}-${subject}-${block.start}`} block={block} variantId={variantId!} subject={subject} initial={data.contexts.find(c => c.subject === subject && c.start_position === block.start)?.content ?? ''} onSaved={refresh} onDirty={value => setDirtySources(prev => ({ ...prev, [`context-${block.start}`]: value }))} />)}</div>
        <div className="sticky top-0 z-10 rounded-xl border border-border bg-surface p-3 space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted">Жасыл — дайын · Сары — тексеру қажет · Ақ — бос</span><Button size="sm" variant="secondary" onClick={() => navigate(() => { const next = rule.slots.find(s => !data.items.some(q => q.subject === subject && q.position === s.position)); if (next) setPosition(next.position) }, false)}>Бос сұраққа өту</Button></div><div className="flex flex-wrap gap-2" aria-label="Сұрақ нөмірін таңдау">{rule.slots.map(s => {
          const exists = data.items.some(q => q.subject === subject && q.position === s.position)
          const invalid = data.validation.issues.some(i => i.subject === subject && i.position === s.position)
          return <button key={s.position} onClick={() => navigate(() => setPosition(s.position), false)} title={`${s.number}. ${TYPE_NAMES[s.question_type]}${invalid ? ' · Тексеру қажет' : ''}`} aria-pressed={position === s.position}
            className={cx('h-11 min-w-11 rounded-xl border px-2 text-sm font-bold', position === s.position && 'ring-2 ring-primary ring-offset-2', invalid && exists ? 'border-warning bg-warning/10' : exists ? 'border-success bg-success/10' : 'border-border bg-surface')}>{s.number}</button>
        })}</div></div>
        {slot && <QuestionEditor key={`${variantId}-${subject}-${position}-${question?.id ?? "new"}`} variantId={variantId!} subject={subject} slot={slot} question={question} contextReady={contextReady} onSaved={refresh} onSaving={setQuestionSaving} onNext={position + 1 < rule.slots.length ? () => setPosition(position + 1) : undefined} onDirty={setDirty} />}
        {question && <Button variant="danger-ghost" onClick={() => { setActionError(''); setPendingDelete(question) }}>Осы сұрақты жою</Button>}
      </>}
      {extras.length > 0 && <Card className="space-y-3 p-5"><h3 className="font-semibold">Құрылымнан тыс ескі сұрақтар</h3><p className="text-sm text-muted">Мәтіндер сақталған. Қажетті мазмұнды тиісті орынға көшіріп, содан кейін артық сұрақты жойыңыз.</p>{extras.map(q => <details key={q.id}><summary>{SUBJECT_NAMES[q.subject] || q.subject} №{q.position + 1} · ID {q.id}</summary><p className="whitespace-pre-wrap py-3">{q.prompt}</p><pre className="overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(q, null, 2)}</pre><Button variant="danger-ghost" onClick={() => { setActionError(''); setPendingDelete(q) }}>Артық сұрақты жою</Button></details>)}</Card>}
    </>}
  </div>
}

function ContextEditor({ block, variantId, subject, initial, onSaved, onDirty }: { block: ContextBlock; variantId: number; subject: string; initial: string; onSaved: () => Promise<void>; onDirty: (value: boolean) => void }) {
  const [text, setText] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setBusy(true); setError('')
    try { await api(`/ent-trial/admin/variants/${variantId}/contexts/${subject}/${block.start}`, { method: 'PUT', body: { content: text } }); setSaved(text); onDirty(false); await onSaved() }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return <Card className="space-y-3 p-4"><details><summary className="cursor-pointer font-semibold">№{block.start + 1}–{block.end + 1} · {saved ? "Контекст сақталған" : "Контекст қажет"}</summary><div className="mt-3 space-y-3">
    <label className="block space-y-2"><span className="font-semibold">Ортақ контекст: №{block.start + 1}–{block.end + 1}</span>
      <textarea className={inputClass} rows={6} maxLength={30000} value={text} onChange={e => { setText(e.target.value); onDirty(e.target.value !== saved) }} placeholder="Контекст бір рет енгізіледі және осы блоктағы барлық сұрақта көрсетіледі." />
    </label>
    <p className="text-xs text-muted">{text.trim() ? text.trim().split(/\s+/).length : 0} сөз{block.word_range ? ` · Қажет: ${block.word_range.join('–')} сөз` : ''}</p>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button variant="secondary" disabled={busy || text === saved} onClick={() => void save()}>{busy ? 'Сақталуда…' : text === saved && saved ? 'Контекст сақталған' : 'Контекстті сақтау'}</Button>
  </div></details></Card>
}

function QuestionEditor({ variantId, subject, slot, question, contextReady, onSaved, onDirty, onNext, onSaving }: { variantId: number; subject: string; slot: Slot; question?: Question; contextReady: boolean; onSaved: () => Promise<void>; onDirty: (value: boolean) => void; onNext?: () => void; onSaving: (value: boolean) => void }) {
  const [prompt, setPrompt] = useState(question?.prompt ?? '')
  const [difficulty] = useState(question?.difficulty ?? null)
  const [imageFileId, setImageFileId] = useState<number | null>(question?.image_file_id ?? null)
  const [legacyImageUrl, setLegacyImageUrl] = useState(question?.image_url ?? '')
  const [imagePlacement, setImagePlacement] = useState<'before' | 'after' | 'marker'>(question?.image_placement ?? 'after')
  const [imageWidth, setImageWidth] = useState(question?.image_width ?? 640)
  const [imageAlt, setImageAlt] = useState(question?.image_alt ?? '')
  const [contextMode, setContextMode] = useState<'shared' | 'addendum' | 'override'>(question?.context_mode ?? 'shared')
  const [contextOverride, setContextOverride] = useState(question?.context_override ?? '')
  const [explanation, setExplanation] = useState(question?.explanation ?? '')
  const [options, setOptions] = useState<Option[]>(Array.from({ length: slot.option_count }, (_, i) => question?.options[i] ?? { text: '', is_correct: false }))
  const [pairs, setPairs] = useState<Pair[]>(Array.from({ length: 2 }, (_, i) => question?.matching_pairs[i] ?? { left_text: '', correct_option_position: null }))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)
  const [changed, setChanged] = useState(false)
  const saving = useRef(false)
  const [uploading, setUploading] = useState(false)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const correctCount = options.filter(o => o.is_correct).length
  const previewUrl = imageFileId ? getFileUrl(imageFileId) : legacyImageUrl
  const supportsFormulaEditor = ["mathematics","math_literacy","physics","chemistry"].includes(subject)
  async function uploadImage(file?: File) {
    if (!file) return
    if (!file.type.startsWith('image/')) { setMessage('Тек сурет файлын таңдаңыз'); return }
    setUploading(true); setMessage('')
    try {
      const formData = new FormData(); formData.append('file', file)
      const uploaded = await api<{ id: number }>('/files/upload', { method: 'POST', formData })
      setImageFileId(uploaded.id); setLegacyImageUrl(''); onDirty(true); setSaved(false); setChanged(true)
    } catch (err) { setMessage((err as Error).message) } finally { setUploading(false) }
  }
  function insertImageMarker() {
    const el = promptRef.current
    const start = el?.selectionStart ?? prompt.length
    const end = el?.selectionEnd ?? start
    const next = `${prompt.slice(0, start)}{{image}}${prompt.slice(end)}`
    setPrompt(next); setImagePlacement('marker'); onDirty(true); setChanged(true); setMessage('')
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + 9, start + 9) })
  }
  function insertLatex(template: string, display = false) {
    const el = promptRef.current
    const start = el?.selectionStart ?? prompt.length
    const end = el?.selectionEnd ?? start
    const expression = prompt.slice(start, end) || template
    const delimiter = display ? '$$' : '$'
    const prefix = start === end && start > 0 && (display ? prompt[start - 1] !== '\n' : !/\s/.test(prompt[start - 1])) ? (display ? '\n' : ' ') : ''
    const suffix = start === end && end < prompt.length && (display ? prompt[end] !== '\n' : !/[\s.,!?;:)]/.test(prompt[end])) ? (display ? '\n' : ' ') : ''
    const wrapped = `${prefix}${delimiter}${expression}${delimiter}${suffix}`
    setPrompt(`${prompt.slice(0, start)}${wrapped}${prompt.slice(end)}`)
    onDirty(true); setSaved(false); setChanged(true)
    const expressionStart = start + prefix.length + delimiter.length
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(expressionStart, expressionStart + expression.length)
    })
  }
  async function save(e?: FormEvent, next = false) {
    e?.preventDefault(); if (saving.current || uploading) return; saving.current = true; onSaving(true); setBusy(true); setMessage(''); setSaved(false)
    try {
      await api('/ent-trial/admin/questions', { method: 'POST', body: { variant_id: variantId, subject, position: slot.position, question_type: slot.question_type, prompt, difficulty, image_url: legacyImageUrl, image_file_id: imageFileId, image_placement: imagePlacement, image_width: imageWidth, image_alt: imageAlt, context_mode: slot.context_start === null ? 'shared' : contextMode, context_override: slot.context_start === null ? '' : contextOverride, explanation, options, matching_pairs: slot.question_type === 'matching' ? pairs : [] } })
      onDirty(false); setSaved(true); setChanged(false); await onSaved(); if (next) onNext?.()
    } catch (err) { setMessage((err as Error).message) } finally { saving.current = false; onSaving(false); setBusy(false) }
  }
  const valid = contextReady && (!!prompt.trim() || !!imageFileId || !!legacyImageUrl) && options.every(o => o.text.trim()) && new Set(options.map(o => o.text.trim().toLowerCase())).size === options.length && (slot.question_type === "matching" ? pairs.every(p => p.left_text.trim() && p.correct_option_position !== null) : slot.question_type === "multi_choice" ? correctCount >= 1 && correctCount <= 3 : correctCount === 1)
  useEffect(() => { if (!changed || !valid || busy || uploading || message) return; const timer = setTimeout(() => void save(), 1800); return () => clearTimeout(timer) }, [changed, valid, busy, uploading, message, prompt, options, pairs, explanation, contextMode, contextOverride, imageFileId, imagePlacement, imageWidth, imageAlt])
  return <Card className="p-5 sm:p-6"><form onSubmit={e => void save(e)} onChange={() => { onDirty(true); setSaved(false); setChanged(true); setMessage('') }} className="space-y-5"><fieldset disabled={busy} className="space-y-5">
    <div><h3 className="text-xl font-bold">№{slot.number} · {TYPE_NAMES[slot.question_type]}</h3><p className="mt-1 text-sm text-muted">{slot.max_points} балл. Түрін немесе нөмірін өзгертуге болмайды.{slot.context_start !== null ? ' Контекст жоғарыдағы ортақ блоктан алынады.' : ''}</p></div>
    {slot.context_start !== null && <details className="rounded-xl border border-border p-4" open={contextMode !== 'shared'}><summary className="cursor-pointer font-semibold">Осы сұрақтың контекстін жеке баптау</summary><div className="mt-4 space-y-3">
      <p className="text-sm text-muted">Әдетте «Ортақ контекст» қалдырыңыз. Тек осы сұраққа қосымша түсініктеме қосуға немесе ортақ мәтінді ауыстыруға болады.</p>
      <select aria-label="Контекстті қолдану тәсілі" className={inputClass} value={contextMode} onChange={e => setContextMode(e.target.value as typeof contextMode)}><option value="shared">Ортақ контекстті өзгеріссіз қолдану</option><option value="addendum">Ортақ контекстке мәтін қосу</option><option value="override">Тек осы сұрақта контекстті ауыстыру</option></select>
      {contextMode !== 'shared' && <textarea aria-label="Сұрақтың жеке контексті" className={inputClass} rows={4} maxLength={30000} required value={contextOverride} onChange={e => setContextOverride(e.target.value)} placeholder={contextMode === 'addendum' ? 'Ортақ контексттен кейін көрсетілетін қосымша мәтін' : 'Тек осы сұрақта көрсетілетін контекст'} />}
      {question?.context_text && !question.context_override && <p className="rounded-xl bg-warning/10 p-3 text-sm">Ескі жеке контекст табылды. Қажет болса, оны осы өріске көшіріңіз: {question.context_text}</p>}
    </div></details>}
    <label className="block space-y-2"><span>Сұрақ мәтіні</span><textarea ref={promptRef} maxLength={10000} className={inputClass} rows={5} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={subject === 'mathematics' ? 'Мысалы: $x^2 + 5x - 6 = 0$ теңдеуін шешіңіз.' : subject === 'chemistry' ? 'Мысалы: $\\ce{CO2 + C <=> 2CO}$ реакциясын талдаңыз.' : 'Сурет сұрақтың толық мәтінін қамтыса, бұл өрісті бос қалдыруға болады.'} /></label>
    {supportsFormulaEditor && <Card className="space-y-4 border-primary/20 bg-primary-soft/30 p-4">
      <div><h4 className="font-semibold">{subject === 'chemistry' ? 'Химиялық формулалар мен реакциялар' : 'LaTeX формуласы'}</h4>{subject === 'chemistry'
        ? <p className="text-sm text-muted">Химиялық жазба үшін <code>{'$\\ce{...}$'}</code> қолданыңыз. Мұнда индекстерді, зарядтарды, агрегаттық күйлерді, реакция және тепе-теңдік стрелкаларын көрсетуге болады.</p>
        : <p className="text-sm text-muted">Жол ішіндегі формула үшін <code>$...$</code>, жеке жолдағы формула үшін <code>$$...$$</code> қолданыңыз. Белгіленген мәтінді батырма формулаға айналдырады.</p>}</div>
      <div className="flex flex-wrap gap-2">
        {subject === 'chemistry' ? <>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\ce{CO2}')}>Химиялық формула</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\ce{CO2(g) + C(s) <=> 2CO(g)}')}>Тепе-теңдік реакциясы</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\ce{C3H6 ->[+ Cl2] A ->[+ KOH][спирт] B ->[+ H2O, Hg^{2+}] C}', true)}>Реакциялар тізбегі</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('K = \\frac{[\\ce{CO}]^2}{[\\ce{CO2}]}', true)}>Тепе-теңдік константасы</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\ce{Fe^{3+} + 3OH^- -> Fe(OH)3 v}')}>Иондар және тұнба</Button>
        </> : <>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('x^2')}>x²</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\frac{a}{b}')}>Бөлшек</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\sqrt{x}')}>Түбір</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('x_1, x_2')}>Индекстер</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => insertLatex('\\begin{cases}x+y=5\\\\x-y=1\\end{cases}', true)}>Теңдеулер жүйесі</Button>
        </>}
      </div>
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Алдын ала қарау</p>
        {prompt ? <LatexText text={prompt.replaceAll('{{image}}', '[Сурет]')} className="leading-relaxed" /> : <p className="text-sm text-muted">{subject === 'chemistry' ? 'Химиялық өрнек енгізілгеннен кейін осы жерде көрсетіледі.' : 'Формула енгізілгеннен кейін осы жерде көрсетіледі.'}</p>}
      </div>
    </Card>}
    <Card className="space-y-4 bg-surface-muted p-4"><div><h4 className="font-semibold">Сұрақ суреті (міндетті емес)</h4><p className="text-sm text-muted">Кез келген сұраққа JPG, PNG, GIF немесе WebP жүктеуге болады.</p></div>
      <input aria-label="Сұрақ суретін жүктеу" type="file" accept="image/png,image/jpeg,image/gif,image/webp" disabled={uploading} onChange={e => { void uploadImage(e.target.files?.[0]); e.currentTarget.value = '' }} />
      {uploading && <p className="text-sm text-muted">Сурет жүктелуде…</p>}
      {previewUrl && <>{imageFileId ? <AuthImage fileId={imageFileId} alt={imageAlt || 'Сұрақ суреті'} className="max-h-72 max-w-full rounded-xl object-contain" style={{ width: Math.min(imageWidth, 760) }} /> : <img src={previewUrl} alt={imageAlt || 'Сұрақ суреті'} className="max-h-72 max-w-full rounded-xl object-contain" style={{ width: Math.min(imageWidth, 760) }} />}
        <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-2"><span className="text-sm">Суреттің орны</span><select className={inputClass} value={imagePlacement} onChange={e => setImagePlacement(e.target.value as typeof imagePlacement)}><option value="before">Мәтіннің алдында</option><option value="after">Мәтіннен кейін</option><option value="marker">Мәтін ішіндегі белгі орнында</option></select></label>
          <label className="space-y-2"><span className="text-sm">Ені: {imageWidth}px</span><input className="w-full" type="range" min="120" max="1200" step="20" value={imageWidth} onChange={e => setImageWidth(Number(e.target.value))} /></label></div>
        {imagePlacement === 'marker' && <div className="space-y-2"><Button type="button" variant="secondary" onClick={insertImageMarker}>Курсор тұрған жерге сурет орнын қою</Button><p className="text-xs text-muted">Мәтінде <code>{'{{image}}'}</code> белгісі болуы керек. Оны мәтін ішінде жылжытуға болады.</p></div>}
        <label className="block space-y-2"><span className="text-sm">Сурет сипаттамасы</span><input className={inputClass} maxLength={500} value={imageAlt} onChange={e => setImageAlt(e.target.value)} placeholder="Мысалы: функция графигі" /></label>
        <Button type="button" variant="danger-ghost" onClick={() => { if (!confirm('Суретті сұрақтан алып тастағыңыз келе ме?')) return; setImageFileId(null); setLegacyImageUrl(''); setImagePlacement('after'); setPrompt(v => v.replace('{{image}}', '')); onDirty(true); setChanged(true); setSaved(false) }}>Суретті сұрақтан алып тастау</Button></>}
    </Card>
    <fieldset className="space-y-3"><legend className="mb-2 font-semibold">{slot.option_count} жауап нұсқасы{slot.question_type === 'matching' ? ' · дұрыс сәйкестіктер төменде таңдалады' : ' · дұрысын белгілеңіз'}</legend>
      {options.map((o, i) => <div key={i} className="flex items-center gap-3">
        {slot.question_type !== 'matching' && <input aria-label={`${String.fromCharCode(65 + i)} дұрыс жауап`} type={slot.question_type === 'multi_choice' ? 'checkbox' : 'radio'} name="correct-option" checked={o.is_correct} onChange={e => setOptions(prev => prev.map((v, j) => ({ ...v, is_correct: j === i ? e.target.checked : slot.question_type === 'multi_choice' ? v.is_correct : false })))} className="h-5 w-5" />}
        <label className="flex flex-1 items-center gap-2"><span className="font-semibold">{String.fromCharCode(65 + i)}</span><div className="min-w-0 flex-1 space-y-1"><input required aria-label={`Жауап ${String.fromCharCode(65 + i)}`} maxLength={2000} className={inputClass} value={o.text} onChange={e => setOptions(prev => prev.map((v, j) => j === i ? { ...v, text: e.target.value } : v))} />{supportsFormulaEditor && o.text.includes('$') && <LatexText text={o.text} className="rounded-lg bg-surface-muted px-3 py-2 text-sm" />}</div></label>
      </div>)}
      {slot.question_type !== 'matching' && <p className="text-sm text-muted">Дұрыс жауаптар: {correctCount}. Қажет: {slot.question_type === 'multi_choice' ? '1–3' : '1'}.</p>}
    </fieldset>
    {slot.question_type === 'matching' && <fieldset className="space-y-3"><legend className="mb-2 font-semibold">Сәйкестендіру жолдары</legend>{pairs.map((p, i) => <div key={i} className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-2"><span>Жол {String.fromCharCode(65 + i)}</span><input required maxLength={1000} className={inputClass} value={p.left_text} onChange={e => setPairs(prev => prev.map((v, j) => j === i ? { ...v, left_text: e.target.value } : v))} /></label>
      <label className="space-y-2"><span>Дұрыс сәйкестік</span><select required className={inputClass} value={p.correct_option_position ?? ''} onChange={e => setPairs(prev => prev.map((v, j) => j === i ? { ...v, correct_option_position: e.target.value === '' ? null : Number(e.target.value) } : v))}><option value="">Таңдаңыз</option>{options.map((o, j) => <option key={j} value={j}>{String.fromCharCode(65 + j)} · {o.text || 'Толтырылмаған'}</option>)}</select></label>
    </div>)}</fieldset>}
    <label className="block space-y-2"><span>Түсіндірме (тест аяқталғаннан кейін көрсетіледі)</span><textarea maxLength={5000} className={inputClass} rows={3} value={explanation} onChange={e => setExplanation(e.target.value)} /></label>
    {message && <p role="alert" className="text-sm text-danger">{message}</p>}{saved && <p role="status" className="text-sm text-success-foreground">Сұрақ сақталды</p>}
    {!contextReady && <p className="rounded-xl bg-warning/10 p-3 text-sm">Алдымен жоғарыдағы осы блоктың ортақ контекстін толтырып, сақтаңыз. Мәтін көлемі талапқа сай болуы керек.</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !contextReady}>{busy ? 'Сақталуда…' : `№${slot.number} сұрағын сақтау`}</Button>{onNext && <Button type="button" variant="secondary" disabled={!valid || busy} onClick={() => void save(undefined,true)}>Сақтау және келесі сұрақ</Button>}</div>
  </fieldset></form></Card>
}
