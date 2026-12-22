'use client'

import { useEffect, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { api, fetcher, getToken } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { resultPhoto, type AdminStudentResult } from '@/lib/student-results'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Card, Input, Modal } from '../../components/ui'

const endpoint = '/admin/student-results'
const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
const blank = { full_name: '', score: '', subjects: '', initial_score: '', university: '', major: '', quote: '', published: false }

function Portrait({ row }: { row: AdminStudentResult }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!row.uploaded) { setUrl(resultPhoto(row.photo)); return }
    let active = true, objectUrl: string | undefined
    const controller = new AbortController()
    fetch(base + endpoint + '/' + row.id + '/photo', { headers: { Authorization: 'Bearer ' + getToken() }, signal: controller.signal })
      .then(response => { if (!response.ok) throw Error('Фото'); return response.blob() })
      .then(blob => { if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) } }).catch(() => { if(active) setUrl(undefined) })
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [row.id, row.photo, row.uploaded, row.updated_at])
  return url ? <img src={url} alt={row.full_name} className="h-16 w-16 rounded-xl object-cover" /> : <div className="h-16 w-16 rounded-xl bg-surface-muted grid place-items-center text-muted">Фото</div>
}

export default function StudentResultsAdmin() {
  const { user } = useAuth()
  const { data, error, mutate } = useSWR<AdminStudentResult[]>(user?.role === 'admin' ? endpoint : null, fetcher)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState<AdminStudentResult | null | undefined>(undefined)
  const [form, setForm] = useState(blank)
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState<string>()
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<AdminStudentResult | null>(null)

  useEffect(() => { if (!photo) { setPreview(undefined); return }; const url = URL.createObjectURL(photo); setPreview(url); return () => URL.revokeObjectURL(url) }, [photo])
  function open(row: AdminStudentResult | null) {
    setEditing(row); setPhoto(null); setFailure(''); setMessage('')
    setForm(row ? { full_name: row.full_name, score: String(row.score), subjects: row.subjects, initial_score: row.initial_score === null ? '' : String(row.initial_score), university: row.university, major: row.major, quote: row.quote, published: row.published } : blank)
  }
  async function run(action: () => Promise<unknown>, close = false) {
    if (busy) return
    setBusy(true); setFailure(''); setMessage('')
    try { await action(); await mutate(); setMessage('Өзгерістер сақталды.'); if (close) { setEditing(undefined); setDeleting(null) } }
    catch (err) { setFailure(err instanceof Error ? err.message : 'Қате орын алды.') }
    finally { setBusy(false) }
  }
  function payload(values: typeof blank, file?: File | null) {
    const body = new FormData()
    body.append('payload', JSON.stringify({...values, score: Number(values.score), initial_score: values.initial_score === '' ? null : Number(values.initial_score)}))
    if (file) body.append('photo', file)
    return body
  }
  function save(e: FormEvent) {
    e.preventDefault()
    if (!form.full_name.trim() || form.score === '' || !Number.isInteger(Number(form.score)) || Number(form.score) < 0 || Number(form.score) > 140 || (form.initial_score !== '' && (!Number.isInteger(Number(form.initial_score)) || Number(form.initial_score) < 0 || Number(form.initial_score) > 140))) { setFailure('Аты-жөні мен баллды тексеріңіз. Балл 0–140 аралығында болуы керек.'); return }
    if (form.published && (!form.subjects.trim() || !(photo || editing?.photo))) { setFailure('Жариялау үшін фото және бейіндік пәндер қажет.'); return }
    void run(() => api(editing ? endpoint + '/' + editing.id : endpoint, { method: editing ? 'PUT' : 'POST', formData: payload(form, photo) }), true)
  }
  const visible = data?.filter(row => row.full_name.toLocaleLowerCase().includes(search.toLocaleLowerCase()) && (filter === 'all' || row.published === (filter === 'published'))) ?? []
  if (user?.role !== 'admin') return <div className="p-6">Қолжетімділік жоқ.</div>
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-bold">Оқушы нәтижелері</h1><p className="text-muted">Басты беттегі түлектердің нәтижелерін басқарыңыз.</p></div><Button onClick={() => open(null)} disabled={busy}><Plus size={18}/> Түлек қосу</Button></header>
    <div className="flex flex-wrap gap-3"><Input placeholder="Аты бойынша іздеу" value={search} onChange={e => setSearch(e.target.value)}/><select className="rounded-lg border border-border bg-surface p-2" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Барлығы</option><option value="published">Жарияланған</option><option value="hidden">Жасырын</option></select></div>
    {message && <p role="status" className="text-success">{message}</p>}{failure && editing === undefined && <p role="alert" className="text-danger">{failure}</p>}
    {error ? <p role="alert">Нәтижелер жүктелмеді. <Button onClick={() => mutate()}>Қайталау</Button></p> : !data ? <p>Жүктелуде…</p> : <Card className="divide-y divide-border">{visible.length ? visible.map(row => {
      const index = data.findIndex(item => item.id === row.id)
      return <div key={row.id} className="flex flex-wrap items-center gap-4 p-4"><Portrait row={row}/><div className="min-w-40 flex-1"><h2 className="font-bold">{row.full_name} · {row.score} балл</h2><p className="text-sm text-muted">{row.subjects}</p><span className={row.published ? 'text-success text-sm' : 'text-muted text-sm'}>{row.published ? 'Жарияланған' : 'Жасырын'}</span></div>
        <div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" aria-label={row.full_name + ' жоғары'} disabled={busy || index === 0} onClick={() => run(() => api(endpoint + '/' + row.id + '/move', {body:{direction:-1}}))}><ArrowUp size={16}/></Button><Button variant="secondary" size="sm" aria-label={row.full_name + ' төмен'} disabled={busy || index === data.length - 1} onClick={() => run(() => api(endpoint + '/' + row.id + '/move', {body:{direction:1}}))}><ArrowDown size={16}/></Button><Button variant="secondary" size="sm" disabled={busy} onClick={() => open(row)}><Pencil size={16}/> Өңдеу</Button><Button variant="secondary" size="sm" disabled={busy} onClick={() => run(() => api(endpoint + '/' + row.id, {method:'PUT',formData:payload({full_name:row.full_name,score:String(row.score),subjects:row.subjects,initial_score:row.initial_score===null?'':String(row.initial_score),university:row.university,major:row.major,quote:row.quote,published:!row.published})}))}>{row.published ? 'Жасыру' : 'Жариялау'}</Button><Button variant="secondary" size="sm" disabled={busy} onClick={() => {setDeleting(row);setFailure('')}}><Trash2 size={16}/> Жою</Button></div></div>
    }) : <p className="p-5 text-muted">Нәтижелер жоқ.</p>}</Card>}
    {editing !== undefined && <Modal open closeDisabled={busy} onClose={() => !busy && setEditing(undefined)} title={editing ? 'Нәтижені өңдеу' : 'Түлек қосу'}><form onSubmit={save} className="space-y-4">
      {preview ? <img src={preview} alt="Алдын ала қарау" className="h-28 w-28 rounded-lg object-cover"/> : editing && <Portrait row={editing}/>}
      <label className="block text-sm font-medium">Фото<input type="file" accept="image/jpeg,image/png,image/webp" className="block mt-1 w-full" onChange={e => {const file=e.target.files?.[0]; if(!file)return;if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){setFailure('JPG, PNG немесе WebP, 5 МБ дейін.');e.target.value='';setPhoto(null);return}setPhoto(file);setFailure('')}}/></label>
      {([['full_name','Аты-жөні'],['score','ҰБТ баллы'],['subjects','Бейіндік пәндер'],['initial_score','Бастапқы балл'],['university','Университет'],['major','Мамандық']] as const).map(([key,label])=><label key={key} className="block text-sm font-medium">{label}<Input className="mt-1" type={key.endsWith('score')?'number':'text'} min={key.endsWith('score')?0:undefined} max={key.endsWith('score')?140:undefined} required={key==='full_name'||key==='score'} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
      <label className="block text-sm font-medium">Пікір<textarea className="mt-1 w-full rounded-lg border border-border p-2" maxLength={600} rows={3} value={form.quote} onChange={e=>setForm({...form,quote:e.target.value})}/></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.published} onChange={e=>setForm({...form,published:e.target.checked})}/> Жариялау</label>
      {failure && <p role="alert" className="text-danger">{failure}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={()=>setEditing(undefined)}>Бас тарту</Button><Button type="submit" disabled={busy}>Сақтау</Button></div>
    </form></Modal>}
    {deleting && <Modal open closeDisabled={busy} title="Нәтижені жою" onClose={()=>!busy&&setDeleting(null)}><p>{deleting.full_name} — нәтижені жою керек пе?</p>{failure&&<p role="alert" className="text-danger">{failure}</p>}<div className="mt-4 flex justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={()=>setDeleting(null)}>Бас тарту</Button><Button disabled={busy} onClick={()=>run(()=>api(endpoint+'/'+deleting.id,{method:'DELETE'}),true)}>Жою</Button></div></Modal>}
  </div>
}
