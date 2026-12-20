'use client'

import { useState } from 'react'
import { api, downloadApiFile, fetcher } from '@/lib/api'
import { Button, Card, ErrorState, Modal, Select } from '@/components/ui'
import { SUBJECT_NAMES, TYPE_NAMES } from '@/lib/ent'
import LatexText from './latex-text'
import AuthImage from './auth-image'
import useSWR from 'swr'

type Question = {
  subject: string; position: number; prompt: string; question_type: string
  options: { text: string; is_correct: boolean }[]
  matching_pairs: { left_text: string; correct_option_position: number | null }[]
  image_file_id?: number | null; image_url?: string; embedded_image?: {filename:string; data:string}
  context_mode?: string; context_override?: string
}
type Context = { subject: string; start_position: number; content: string }
type Batch = { questions: Question[]; contexts: Context[]; warnings?: string[] }
type BankItem = { id: number; subject: string; kind: string; topic: string; context: string; questions: Question[] }

export default function EntAuthoringTools({ variantId, data, onSaved }: {
  variantId: number
  data: { items: Question[]; contexts: Context[]; validation: { ready: boolean } }
  onSaved: () => Promise<void>
}) {
  const [mode, setMode] = useState<'import'|'bank'|'preview'|null>(null)
  const [batch, setBatch] = useState<Batch|null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [topic, setTopic] = useState('')
  const [saveSubject, setSaveSubject] = useState('')
  const [subject, setSubject] = useState('')
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState(0)
  const { data: bank, mutate } = useSWR<{items: BankItem[]}>(mode === 'bank' ? '/ent-trial/admin/bank' + (subject ? '?subject='+subject : '') : null, fetcher)
  const questions = data.items
  const q = questions[selection]
  function open(next: typeof mode) { setError(''); setBatch(null); setSelection(0); setMode(next) }
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try { await action() } catch(e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const base = '/ent-trial/admin/variants/' + variantId
  return <Card className="p-3 space-y-2">
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" onClick={() => open('import')}>Word / PDF импорт</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => downloadApiFile(base+'/export-docx','unt.docx'))}>Word экспорт</Button>
      <Button size="sm" variant="secondary" onClick={() => open('bank')}>Сұрақтар банкі</Button>
      <Button size="sm" variant="secondary" disabled={!questions.length} onClick={() => open('preview')}>Оқушы ретінде көру</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => {await onSaved();setNotice(data.validation.ready ? 'Нұсқа дайын' : 'Тексеру нәтижесі төменде көрсетілген')})}>Нұсқаны тексеру</Button>
    </div>
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
    {!mode && error && <ErrorState message={error} />}
    <Modal open={mode!==null} onClose={() => setMode(null)} closeDisabled={busy} title={mode==='import'?'Word / PDF импорт':mode==='bank'?'Сұрақтар банкі':'Оқушы ретінде көру'}>
      <div className="space-y-4">
      {mode==='import' && <>
        <p className="text-sm text-muted">Пән, сұрақ нөмірі және жауап кілті көрсетілген .docx немесе мәтіндік PDF. Word сұрақ суреттерін импорттайды. PDF мәтіндік болуы керек. Word экспорты осы платформаның сурет ID-ін сақтайды.</p>
        <details><summary className="cursor-pointer text-sm font-semibold">Файл үлгісі</summary><pre className="whitespace-pre-wrap text-xs bg-surface-muted p-3">{'<subject> math_literacy\n<question> 1 2+2=?\n<variant_correct> 4\n<variant> 3\n<variant> 5\n<variant> 6\n<explanation> 2+2=4\n<context> 11 Ортақ мәтін\n<pair> B Сәйкестендіру жолы\n<key> A C'}</pre><p className="text-xs text-muted">Контекст пен жұп белгілерін тиісті сұрақ түріне ғана қолданыңыз. &lt;key&gt; белгісі жауаптардан кейін беріледі.</p></details>
        <input type="file" accept=".docx,.pdf" disabled={busy} aria-label="Word немесе PDF файлы" onChange={e => {const file=e.target.files?.[0]; if(file) void run(async()=>{setBatch(null); const formData=new FormData();formData.append('file',file);setBatch(await api<Batch>(base+'/import-docx',{method:'POST',formData}))})}} />
        {batch && <>{!!batch.warnings?.length&&<details className="text-sm text-warning-foreground"><summary>Тексеру қажет: {batch.warnings.length}</summary>{batch.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}<p className="font-medium">{batch.questions.length} сұрақ · {batch.contexts.length} контекст</p><div className="max-h-72 overflow-auto space-y-3">{batch.questions.map((item,i)=><div key={i} className="border-b border-border pb-2 text-sm"><p>{SUBJECT_NAMES[item.subject]} №{item.position+1} · {TYPE_NAMES[item.question_type]}</p><LatexText text={item.prompt}/>{item.embedded_image && <p className="text-xs text-muted">Сурет: {item.embedded_image.filename}</p>}{item.options.map((o,j)=><label className="flex gap-2 items-center" key={j}><input type="checkbox" checked={o.is_correct} onChange={e=>{const checked=e.target.checked;setBatch(current=>current&&({...current,questions:current.questions.map((v,k)=>k===i?{...v,options:v.options.map((opt,l)=>l===j?{...opt,is_correct:checked}:opt)}:v)}))}}/><LatexText text={o.text}/></label>)}{item.matching_pairs.map((p,j)=><p key={j}>{p.left_text} → {p.correct_option_position===null?'—':String.fromCharCode(65+p.correct_option_position)}</p>)}</div>)}</div><Button disabled={busy} onClick={()=>void run(async()=>{const prepared = [...batch.questions]; for(let i=0;i<prepared.length;i++){const item=prepared[i];if(item.embedded_image&&!item.image_file_id){const raw=Uint8Array.from(atob(item.embedded_image.data),c=>c.charCodeAt(0));const form=new FormData();form.append('file',new Blob([raw]),item.embedded_image.filename);const uploaded=await api<{id:number}>('/files/upload',{method:'POST',formData:form});prepared[i]={...item,image_file_id:uploaded.id,embedded_image:undefined};setBatch({...batch,questions:[...prepared]})}} const result=await api<{count:number}>(base+'/import-confirm',{method:'POST',body:{...batch,questions:prepared.map(q=>({...q,embedded_image:undefined,variant_id:variantId}))}});setMode(null);setNotice(result.count+' сұрақ импортталды');await onSaved()})}>Импортты растау</Button></>}
      </>}
      {mode==='bank' && <>
        <Select aria-label="Банкке сақталатын пән" value={saveSubject} onChange={e=>setSaveSubject(e.target.value)}><option value="">Нұсқаның барлық пәндері</option>{Array.from(new Set(data.items.map(q=>q.subject))).map(key=><option key={key} value={key}>{SUBJECT_NAMES[key]}</option>)}</Select>
        <label className="block text-sm">Тақырып<input className="w-full rounded-lg border border-border p-2" value={topic} onChange={e=>setTopic(e.target.value)}/></label>
        <Button disabled={busy||!data.items.length} onClick={()=>void run(async()=>{const result=await api<{count:number}>(base+'/bank',{method:'POST',body:{topic,subject:saveSubject||null}});setNotice(result.count+' жаңа жазба банкке қосылды');await mutate()})}>Дайын сұрақтарды банкке қосу</Button>
        <Button disabled={busy||!!data.items.length||!!data.contexts.length} onClick={()=>void run(async()=>{const result=await api<{count:number}>(base+'/assemble',{method:'POST'});setMode(null);setNotice(result.count+' сұрақ автоматты түрде жиналды');await onSaved()})}>Банктен автоматты жинау</Button>
        <p className="text-xs text-muted">Автоматты жинау бос нұсқаға қолданылады. Ортақ контекст сұрақтары бірге сақталады.</p>
        <Select aria-label="Банк пәні" value={subject} onChange={e=>setSubject(e.target.value)}><option value="">Барлық пәндер</option>{Object.entries(SUBJECT_NAMES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select>
        <input className="w-full rounded-lg border border-border p-2" placeholder="Сұрақ немесе тақырып іздеу" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="max-h-80 overflow-auto space-y-2">{bank?.items.filter(e=>[e.topic,...e.questions.map(q=>q.prompt)].join(' ').toLowerCase().includes(search.toLowerCase())).map(entry=><details key={entry.id} className="border border-border rounded-lg p-2 text-sm"><summary>{SUBJECT_NAMES[entry.subject]} · {TYPE_NAMES[entry.kind]} · {entry.topic||'—'} · {entry.questions.length} сұрақ</summary>{entry.context&&<LatexText text={entry.context}/>} {entry.questions.map((item,i)=><div key={i} className="py-2"><LatexText text={item.prompt}/>{item.options.map((o,j)=><p key={j} className={o.is_correct?'text-success-foreground':''}>{String.fromCharCode(65+j)}. {o.text}</p>)}</div>)}</details>)}</div>
        {!bank?.items.length && <p className="text-sm text-muted">Сұрақтар әзірге жоқ.</p>}{notice&&<p role="status">{notice}</p>}
      </>}
      {mode==='preview' && q && <>
        <div className="flex flex-wrap gap-1">{questions.map((item,i)=><Button key={i} size="sm" variant={selection===i?'primary':'secondary'} onClick={()=>setSelection(i)}>{i+1}</Button>)}</div>
        <p className="text-sm text-muted">{SUBJECT_NAMES[q.subject]} · №{q.position+1} · {TYPE_NAMES[q.question_type]}</p>
        {q.question_type==='context' && <LatexText text={q.context_mode==='override'?q.context_override||'':(data.contexts.filter(c=>c.subject===q.subject&&c.start_position<=q.position).sort((a,b)=>b.start_position-a.start_position)[0]?.content||'')+(q.context_mode==='addendum'?'\n'+q.context_override:'')}/>}
        <LatexText text={q.prompt.replaceAll('{{image}}','')}/>
        {q.image_file_id ? <AuthImage fileId={q.image_file_id} alt="Сұрақ суреті" className="max-w-full max-h-64"/> : q.image_url ? <img src={q.image_url} alt="Сұрақ суреті" className="max-w-full max-h-64"/> : null}
        {q.options.map((o,i)=><label key={selection+'-'+i} className="flex items-center gap-2 border border-border rounded-lg p-3">{q.question_type!=='matching'&&<input type={q.question_type==='multi_choice'?'checkbox':'radio'} name={'preview-'+selection}/>}<LatexText text={o.text}/></label>)}
        {q.matching_pairs.map((p,i)=><label key={i} className="block">{p.left_text}<Select><option>Таңдаңыз</option>{q.options.map((o,j)=><option key={j}>{o.text}</option>)}</Select></label>)}
        <div className="flex justify-between"><Button disabled={selection===0} variant="secondary" onClick={()=>setSelection(n=>n-1)}>Алдыңғы</Button><Button disabled={selection===questions.length-1} onClick={()=>setSelection(n=>n+1)}>Келесі</Button></div>
      </>}
      {error&&<ErrorState message={error}/>}
      </div>
    </Modal>
  </Card>
}
