'use client'

import { Suspense, useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useSearchParams } from 'next/navigation'
import { overviewApi } from '@/lib/admin-overview'
import { api, fetcher, getToken } from '@/lib/api'
import { audienceLabels, formatLabels, utmFields } from '@/lib/consultation'
import { Badge, Button, Card, Input, Modal, Select } from '../../components/ui'

const statuses = {new:'Жаңа',contacted:'Байланыста',no_answer:'Жауап бермеді',consulted:'Кеңес берілді',enrolled:'Тіркелді',declined:'Бас тартты',archived:'Мұрағат',closed:'Жабылды'} as const
const paths = {quiz:'Сауалнама',quick:'Жедел',legacy:'Бұрынғы форма'} as const
type Status = keyof typeof statuses
type Lead = {id:number;name:string;phone:string;course:string;branch:string;status:Status;created_at:string;updated_at:string;audience_label:string;format_label:string;source:keyof typeof paths;manager_comment:string;manager_id:number|null;utm:Record<string,string>;consent_at:string|null}
type Details = {lead:Lead;history:{actor_name:string;previous_status:Status;status:Status;created_at:string}[]}
type Funnel = {started_path:'quiz'|'quick'|null;attempts:number;submitted:number;step1:number;step2:number;step3:number;quick:number;whatsapp:number}
type Analytics = {counts:{total:number;today:number;new:number;enrolled:number};paths:Funnel[]}
const dateFormat=new Intl.DateTimeFormat('kk-KZ',{timeZone:'Asia/Almaty',dateStyle:'short',timeStyle:'short'})
const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'})
const endpoint='/admin/leads'
const rate=(done:number,started:number)=>started?`${(100*done/started).toFixed(1)}%`:'0%'
const dropdowns=[['status','Мәртебе',statuses],['audience','Санат',audienceLabels],['study_format','Оқу форматы',formatLabels],['source','Дереккөз',paths]] as const

export default function LeadInbox() {
  return <Suspense fallback={<p>Жүктелуде…</p>}><LinkedInbox /></Suspense>
}
function LinkedInbox() {
  const selected = Number(useSearchParams().get('lead')) || null
  return <Inbox key={selected} initialLead={selected} />
}
function Inbox({initialLead}:{initialLead:number|null}){
  const {mutate: refreshOverview}=useSWRConfig()
  const [filters,setFilters]=useState({q:'',status:'',audience:'',study_format:'',source:'',start:'',end:'',ascending:false,page:1})
  const [query,setQuery]=useState('')
  const [period,setPeriod]=useState('7')
  const [customStart,setCustomStart]=useState('')
  const [customEnd,setCustomEnd]=useState('')
  const [selected,setSelected]=useState<number|null>(initialLead)
  const [notice,setNotice]=useState('')
  const [failure,setFailure]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{const timer=setTimeout(()=>setFilters(old=>({...old,q:query,page:1})),250);return()=>clearTimeout(timer)},[query])
  const body={...filters,start:filters.start||null,end:filters.end||null}
  const {data,error,mutate}=useSWR<{items:Lead[];total:number}>([endpoint+'/search',body],([url,body])=>api(url as string,{body}))
  const today=localDay.format(new Date())
  const from=new Date(today+'T12:00:00Z')
  from.setUTCDate(from.getUTCDate()-Math.max(0,Number(period)-1||0))
  const dates=new URLSearchParams()
  if(period!=='custom'){dates.set('start',localDay.format(from));dates.set('end',today)}
  else{if(customStart)dates.set('start',customStart);if(customEnd)dates.set('end',customEnd)}
  const analytics=useSWR<Analytics>(endpoint+'/analytics?'+dates,fetcher)
  const details=useSWR<Details>(selected?endpoint+'/'+selected:null,fetcher)
  const totals=analytics.data?.paths.reduce((sum,row)=>({attempts:sum.attempts+(row.started_path?row.attempts:0),submitted:sum.submitted+row.submitted,whatsapp:sum.whatsapp+row.whatsapp}),{attempts:0,submitted:0,whatsapp:0})
  const quiz=analytics.data?.paths.find(row=>row.started_path==='quiz')
  const pages=Math.max(1,Math.ceil((data?.total??0)/25))
  function filter(key:keyof typeof filters,value:string|boolean){setFilters(old=>({...old,[key]:value,page:1}))}

  async function save(status:Status,manager_comment:string,assign_self:boolean){
    if(!selected)return
    setBusy(true);setFailure('')
    try{
      await api(endpoint+'/'+selected,{method:'PATCH',body:{status,manager_comment,assign_self}})
      await Promise.all([mutate(),details.mutate(),analytics.mutate(),refreshOverview(overviewApi+'leads')])
      setNotice('Сақталды.')
    }catch(e){setFailure(e instanceof Error?e.message:'Сақтау мүмкін болмады.')}
    finally{setBusy(false)}
  }

  async function download(){
    setBusy(true);setFailure('')
    try{
      const response=await fetch((process.env.NEXT_PUBLIC_API_BASE_URL??'')+endpoint+'/export',{method:'POST',headers:{Authorization:'Bearer '+getToken(),'Content-Type':'application/json'},body:JSON.stringify(body)})
      if(!response.ok)throw Error('Excel файлын жүктеу мүмкін болмады.')
      const url=URL.createObjectURL(await response.blob());const link=document.createElement('a')
      link.href=url;link.download='fenomen-leads.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
    }catch(e){setFailure(e instanceof Error?e.message:'Excel файлын жүктеу мүмкін болмады.')}
    finally{setBusy(false)}
  }

  return <div className="space-y-4">
    <header className="flex items-center justify-between flex-wrap gap-3"><h2 className="text-2xl font-bold">Өтінімдер</h2><Button disabled={busy} onClick={download}>Excel жүктеу</Button></header>
    <div className="grid gap-3 grid-cols-2 xl:grid-cols-5">{[
      ['Барлық өтінімдер',analytics.data?.counts.total],['Бүгінгі өтінімдер',analytics.data?.counts.today],
      ['Жаңа өтінімдер',analytics.data?.counts.new],['Тіркелгендер',analytics.data?.counts.enrolled],['Конверсия',totals&&rate(totals.submitted,totals.attempts)],
    ].map(([label,value])=><Card key={label} className="p-3"><p className="text-sm text-muted">{label}</p><b className="text-2xl">{value??'—'}</b></Card>)}</div>
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">Өтінім жолының аналитикасы</h3><Select aria-label="Аналитика кезеңі" className="w-auto" value={period} onChange={e=>setPeriod(e.target.value)}><option value="1">Бүгін</option><option value="7">Соңғы 7 күн</option><option value="30">Соңғы 30 күн</option><option value="custom">Күн аралығы</option></Select>{period==='custom'&&<><Input aria-label="Аналитика басталуы" type="date" className="w-auto" value={customStart} onChange={e=>setCustomStart(e.target.value)}/><Input aria-label="Аналитика аяқталуы" type="date" className="w-auto" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></>}</div>
      {analytics.error?<p role="alert">Аналитика жүктелмеді. Күн аралығын тексеріңіз.</p>:!totals?<p>Жүктелуде…</p>:<>
        <p>Басталды: <b>{totals.attempts}</b> · Жіберілді: <b>{totals.submitted}</b> · WhatsApp: <b>{totals.whatsapp}</b></p>
        <div className="grid gap-2 sm:grid-cols-2">{(['quiz','quick'] as const).map(key=>{const row=analytics.data?.paths.find(item=>item.started_path===key);return <div key={key} className="rounded-lg border border-border p-3"><b>{paths[key]}</b><p>{row?.submitted??0} / {row?.attempts??0} · {rate(row?.submitted??0,row?.attempts??0)}</p></div>})}</div>
        <p className="text-sm text-muted">Сауалнама: 1-қадам {quiz?.step1??0} → 2-қадам {quiz?.step2??0} → Байланыс {quiz?.step3??0} · Жедел форма ашылды: {analytics.data?.paths.reduce((sum,row)=>sum+row.quick,0)??0}</p>
      </>}
    </Card>
    {notice&&<p role="status">{notice}</p>}{failure&&<p role="alert" className="text-danger">{failure}</p>}
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <Input placeholder="Аты немесе телефон" aria-label="Өтінімді іздеу" value={query} onChange={e=>setQuery(e.target.value)}/>
      {dropdowns.map(([key,label,options])=><Select key={key} aria-label={label} value={filters[key]} onChange={e=>filter(key,e.target.value)}><option value="">{label} · Барлығы</option>{Object.entries(options).map(([value,text])=><option key={value} value={value}>{text}</option>)}</Select>)}
      <Input type="date" aria-label="Өтінімдер · Бастапқы күн" value={filters.start} onChange={e=>filter('start',e.target.value)}/>
      <Input type="date" aria-label="Өтінімдер · Соңғы күн" value={filters.end} onChange={e=>filter('end',e.target.value)}/>
      <Select aria-label="Күні бойынша сұрыптау" value={String(filters.ascending)} onChange={e=>filter('ascending',e.target.value==='true')}><option value="false">Жаңа өтінімдер алдымен</option><option value="true">Ескі өтінімдер алдымен</option></Select>
    </div>
    {error?<p role="alert">Өтінімдер жүктелмеді. Күн аралығын тексеріңіз.</p>:!data?<p>Жүктелуде…</p>:data.items.length===0?<p>Өтінімдер табылмады.</p>:
      <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-left text-sm"><thead className="bg-primary-soft"><tr>{['ID','Аты-жөні','Телефон','Сынып / Санат','Оқу форматы','Дереккөз','Мәртебе','Күні','Әрекеттер'].map(label=><th className="p-3 whitespace-nowrap" key={label}>{label}</th>)}</tr></thead>
        <tbody>{data.items.map(row=><tr className="border-t border-border" key={row.id}>
          <td className="p-3">{row.id}</td><td className="p-3"><button className="font-semibold text-left text-primary hover:underline" onClick={()=>{setFailure('');setSelected(row.id)}}>{row.name||'—'}</button></td><td className="p-3 whitespace-nowrap">{row.phone}</td>
          <td className="p-3">{row.audience_label||'—'}</td><td className="p-3">{row.format_label||'—'}</td><td className="p-3">{paths[row.source]}</td>
          <td className="p-3"><Badge tone={row.status==='new'?'warning':row.status==='enrolled'?'success':row.status==='contacted'||row.status==='consulted'?'primary':'neutral'}>{statuses[row.status]}</Badge></td>
          <td className="p-3 whitespace-nowrap">{dateFormat.format(new Date(row.created_at))}</td>
          <td className="p-3 whitespace-nowrap"><button className="text-primary hover:underline" onClick={()=>{setFailure('');setSelected(row.id)}}>Ашу</button></td>
        </tr>)}</tbody></table></div>}
    <nav className="flex justify-between gap-2 items-center"><Button variant="secondary" disabled={filters.page<=1} onClick={()=>setFilters(old=>({...old,page:old.page-1}))}>Артқа</Button><span>{filters.page} / {pages}</span><Button variant="secondary" disabled={filters.page>=pages} onClick={()=>setFilters(old=>({...old,page:old.page+1}))}>Келесі</Button></nav>
    {selected&&<Modal open side title={`Өтінім №${selected}`} closeDisabled={busy} onClose={()=>setSelected(null)}>
      {details.error?<p role="alert">Деректер жүктелмеді.</p>:details.data?<LeadDetails key={selected} value={details.data} busy={busy} error={failure} onSave={save}/>:<p>Жүктелуде…</p>}
    </Modal>}
  </div>
}

function LeadDetails({value,busy,error,onSave}:{value:Details;busy:boolean;error:string;onSave:(status:Status,comment:string,assign:boolean)=>void}){
  const {lead,history}=value
  const [status,setStatus]=useState(lead.status)
  const [comment,setComment]=useState(lead.manager_comment)
  const [assign,setAssign]=useState(false)
  const [copied,setCopied]=useState('')
  return <form className="space-y-4" onSubmit={e=>{e.preventDefault();onSave(status,comment,assign)}}>
    <b>{lead.name||'Аты көрсетілмеген'}</b>
    <div className="flex flex-wrap gap-3 items-center"><a href={`tel:${lead.phone}`}>{lead.phone}</a><Button type="button" variant="secondary" size="sm" onClick={()=>void navigator.clipboard.writeText(lead.phone).then(()=>setCopied('Көшірілді.'),()=>setCopied('Көшіру мүмкін болмады.'))}>Көшіру</Button><a className="text-primary" href={`https://wa.me/${lead.phone.replace(/\D/g,'')}`} target="_blank" rel="noreferrer">WhatsApp ↗</a></div>{copied&&<span role="status">{copied}</span>}
    <dl className="grid grid-cols-2 gap-2 text-sm">{[
      ['Санат',lead.audience_label],['Оқу форматы',lead.format_label],['Дереккөз',paths[lead.source]],['Курс',lead.course],['Филиал',lead.branch],
      ['Өзгертілген күні',dateFormat.format(new Date(lead.updated_at))],['Жауапты менеджер',lead.manager_id],
      ['Келісім',lead.consent_at?dateFormat.format(new Date(lead.consent_at)):''],
      ...utmFields.map(key=>[key,lead.utm[key]]),
    ].map(([label,text])=><div key={label} className="min-w-0"><dt className="text-muted">{label}</dt><dd className="break-words">{text||'—'}</dd></div>)}</dl>
    <label className="block">Мәртебе<Select value={status} onChange={e=>setStatus(e.target.value as Status)}>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select></label>
    <label className="block">Менеджер пікірі<textarea className="block w-full rounded-lg border border-border p-2" maxLength={4000} rows={4} value={comment} onChange={e=>setComment(e.target.value)}/></label>
    <label className="block"><input type="checkbox" checked={assign} onChange={e=>setAssign(e.target.checked)}/> Өзіме тағайындау</label>
    {error&&<p role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy} type="submit">Сақтау</Button>{lead.status!=='archived'&&<Button type="button" variant="secondary" disabled={busy} onClick={()=>{setStatus('archived');onSave('archived',comment,assign)}}>Мұрағатқа жіберу</Button>}</div>
    <h3 className="font-bold">Мәртебелер тарихы</h3>
    {history.length?history.map((row,i)=><p className="text-sm" key={i}>{dateFormat.format(new Date(row.created_at))} · {row.actor_name} · {statuses[row.previous_status]} → {statuses[row.status]}</p>):<p className="text-sm text-muted">Өзгерістер жоқ.</p>}
  </form>
}
