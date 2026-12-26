'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { api, ApiError, fetcher } from '@/lib/api'
import { faqDefault, type FAQDraft, type FAQItem, type FAQSettings, type FAQState } from '@/lib/faq'
import FenomenFAQ from '../../components/FenomenFAQ'
import { Button, Input, Modal, Textarea } from '../../components/ui'

const endpoint = '/admin/landing/faq'
const settingsFields = [
  ['description', 'Сипаттама', 400],
  ['whatsapp_label', 'WhatsApp батырмасының мәтіні', 80],
  ['whatsapp_message', 'WhatsApp хабарламасының үлгісі', 500],
] as const

function toDraft(state: FAQState): FAQDraft {
  return {
    settings: state.settings,
    items: state.items.map(({ id, question, answer, published }) => ({ id, question, answer, published })),
  }
}

export default function FAQEditor({ whatsapp }: { whatsapp?: string }) {
  const { data, error, mutate } = useSWR<FAQState>(endpoint, fetcher, { revalidateOnFocus: false })
  const { mutate: revalidatePublic } = useSWRConfig()
  const [draft, setDraft] = useState<FAQDraft | null>(null)
  const [baseRevision, setBaseRevision] = useState<number>()
  const [editing, setEditing] = useState<FAQItem | null>(null)
  const [removing, setRemoving] = useState<FAQItem | null>(null)
  const [preview, setPreview] = useState<'published' | 'all' | null>(null)
  const [dark, setDark] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const dragged = useRef<string | null>(null)
  const dirty = draft !== null || editing !== null

  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (!data) return error
    ? <p>FAQ жүктелмеді. <Button type="button" onClick={() => mutate()}>Қайталау</Button></p>
    : <p>Жүктелуде…</p>

  const value = draft ?? toDraft(data)
  const published = value.items.filter(item => item.published)

  function change(next: FAQDraft) {
    setBaseRevision(baseRevision ?? data?.revision)
    setDraft(next)
    setNotice('')
  }

  function settings(changeSet: Partial<FAQSettings>) {
    change({ ...value, settings: { ...value.settings, ...changeSet } })
  }

  function updateItems(items: FAQItem[]) {
    const nextDefault = faqDefault(items.filter(item => item.published), value.settings.default_id)
    change({ items, settings: { ...value.settings, default_id: nextDefault } })
  }

  function move(fromId: string, toIndex: number) {
    const from = value.items.findIndex(item => item.id === fromId)
    if (from < 0 || toIndex < 0 || toIndex >= value.items.length || from === toIndex || busy) return
    const items = [...value.items]
    items.splice(toIndex, 0, ...items.splice(from, 1))
    updateItems(items)
  }

  function saveQuestion(event: FormEvent) {
    event.preventDefault()
    if (!editing || !editing.question.trim() || !editing.answer.trim()) return
    const item = { ...editing, question: editing.question.trim(), answer: editing.answer.trim() }
    updateItems(value.items.some(row => row.id === item.id)
      ? value.items.map(row => row.id === item.id ? item : row)
      : [...value.items, item])
    setEditing(null)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || baseRevision === undefined || busy) return
    const fields = [...draft.settings.heading, ...settingsFields.map(([key]) => draft.settings[key])]
    if (fields.some(field => !field.trim())) {
      setFailure('Тақырыпты, сипаттаманы және WhatsApp мәтіндерін толтырыңыз.')
      return
    }
    setBusy(true)
    setFailure('')
    try {
      const saved = await api<FAQState>(endpoint, { method: 'PUT', body: { ...draft, revision: baseRevision } })
      await mutate(saved, { revalidate: false })
      setDraft(null)
      setBaseRevision(undefined)
      setNotice('FAQ сақталды.')
      void mutate()
      void revalidatePublic('/public/landing')
    } catch (err) {
      setFailure(err instanceof ApiError && err.status === 422
        ? 'Өрістердің ұзындығын және сұрақтар санын тексеріңіз.'
        : err instanceof Error ? err.message : 'FAQ сақталмады.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <form className="space-y-5" onSubmit={save}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Жиі қойылатын сұрақтар</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setPreview('published')}>FAQ алдын ала қарау</Button>
            <Button type="submit" disabled={busy || !draft}>{busy ? 'Сақталуда…' : 'FAQ сақтау'}</Button>
          </div>
        </div>
        <fieldset className="space-y-4" disabled={busy}>
          <label className="block"><input type="checkbox" checked={value.settings.enabled} onChange={event => settings({ enabled: event.target.checked })} /> Бөлімді сайтта көрсету</label>
          <div className="grid gap-3 sm:grid-cols-2">
            {value.settings.heading.map((line, index) => (
              <label className="block text-sm" key={index}>
                Тақырыптың {index + 1}-жолы
                <Input required maxLength={80} value={line} onChange={event => {
                  const heading: FAQSettings['heading'] = [...value.settings.heading]
                  heading[index] = event.target.value
                  settings({ heading })
                }} />
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {settingsFields.map(([key, label, limit]) => (
              <label className="block text-sm" key={key}>
                {label}
                {key === 'whatsapp_label'
                  ? <Input required maxLength={limit} value={value.settings[key]} onChange={event => settings({ [key]: event.target.value })} />
                  : <Textarea required maxLength={limit} rows={2} value={value.settings[key]} onChange={event => settings({ [key]: event.target.value })} />}
              </label>
            ))}
          </div>
          <label className="block text-sm">
            Алдымен ашылатын сұрақ
            <select className="block w-full rounded-lg border border-border bg-surface p-2" value={value.settings.default_id ?? ''}
              onChange={event => settings({ default_id: event.target.value || null })}>
              <option value="">Бірінші жарияланған сұрақ</option>
              {published.map(item => <option key={item.id} value={item.id}>{item.question}</option>)}
            </select>
          </label>
        </fieldset>
        {draft && <p className="text-sm text-muted">FAQ өзгерістерін қолдану үшін «FAQ сақтау» батырмасын басыңыз.</p>}
        {notice && <p role="status" className="text-success">{notice}</p>}
        {failure && <p role="alert" className="text-danger">{failure}</p>}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Сұрақтар</h3>
        <Button type="button" disabled={busy || value.items.length >= 200}
          onClick={() => setEditing({ id: crypto.randomUUID(), question: '', answer: '', published: false })}>Сұрақ қосу</Button>
      </div>
      {!value.items.length && <p className="text-muted">Сұрақтар жоқ.</p>}
      <ol className="divide-y divide-border">
        {value.items.map((item, index) => (
          <li key={item.id} className="flex flex-wrap items-center gap-2 py-3"
            onDragOver={event => { if (dragged.current && !busy) event.preventDefault() }}
            onDrop={event => {
              event.preventDefault()
              if (dragged.current) move(dragged.current, index)
              dragged.current = null
            }}>
            <span aria-hidden="true" className="cursor-grab select-none p-2 text-muted" draggable={!busy}
              onDragStart={event => { dragged.current = item.id; event.dataTransfer.setData('text/plain', item.id); event.dataTransfer.effectAllowed = 'move' }}
              onDragEnd={() => { dragged.current = null }}>⠿</span>
            <div className="min-w-0 flex-1 basis-44 [overflow-wrap:anywhere]">
              <p className="font-semibold">{item.question}</p>
              <p className={item.published ? 'text-sm text-success' : 'text-sm text-muted'}>
                {item.published ? 'Жарияланған' : 'Жоба'}{item.id === faqDefault(published, value.settings.default_id) ? ' · Алдымен ашылады' : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" aria-label={item.question + ' — жоғары'}
                disabled={busy || index === 0} onClick={() => move(item.id, index - 1)}>↑</Button>
              <Button type="button" size="sm" variant="secondary" aria-label={item.question + ' — төмен'}
                disabled={busy || index === value.items.length - 1} onClick={() => move(item.id, index + 1)}>↓</Button>
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(item)}>Өңдеу</Button>
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => updateItems(value.items.map(row =>
                row.id === item.id ? { ...row, published: !row.published } : row))}>{item.published ? 'Жасыру' : 'Жариялау'}</Button>
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setRemoving(item)}>Жою</Button>
            </div>
          </li>
        ))}
      </ol>

      {editing && <Modal open title={value.items.some(item => item.id === editing.id) ? 'Сұрақты өңдеу' : 'Сұрақ қосу'} onClose={() => setEditing(null)}>
        <form className="space-y-4" onSubmit={saveQuestion}>
          <label className="block">Сұрақ<Input required maxLength={180} value={editing.question} onChange={event => setEditing({ ...editing, question: event.target.value })} /></label>
          <label className="block">Жауап<Textarea required maxLength={1200} rows={6} value={editing.answer} onChange={event => setEditing({ ...editing, answer: event.target.value })} /></label>
          <label className="block"><input type="checkbox" checked={editing.published} onChange={event => setEditing({ ...editing, published: event.target.checked })} /> Сайтта жариялау</label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Бас тарту</Button>
            <Button type="submit" disabled={!editing.question.trim() || !editing.answer.trim()}>Дайын</Button>
          </div>
        </form>
      </Modal>}
      {removing && <Modal open title="Сұрақты жою" onClose={() => setRemoving(null)}>
        <p className="[overflow-wrap:anywhere]">{removing.question}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setRemoving(null)}>Бас тарту</Button>
          <Button type="button" onClick={() => {
            updateItems(value.items.filter(item => item.id !== removing.id))
            setRemoving(null)
          }}>Жоюды растау</Button>
        </div>
      </Modal>}
      {preview && <Modal open wide title="FAQ алдын ала қарау" onClose={() => setPreview(null)}>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setDark(!dark)}>{dark ? 'Жарық тақырып' : 'Қараңғы тақырып'}</Button>
          <Button type="button" variant="secondary" onClick={() => setPreview(preview === 'all' ? 'published' : 'all')}>
            {preview === 'all' ? 'Жарияланған сұрақтар' : 'Жобаларды да көрсету'}
          </Button>
        </div>
        {preview === 'published' && (!value.settings.enabled || !published.length)
          ? <p className="text-muted">FAQ сайтта көрсетілмейді.</p>
          : <FenomenFAQ key={preview} content={{ settings: { ...value.settings, enabled: true }, items: preview === 'all' ? value.items : published }}
            dark={dark} whatsapp={whatsapp} preview />}
      </Modal>}
    </div>
  )
}
