'use client'

import { Suspense, useEffect, useState } from 'react'
import useSWR from 'swr'
import { useSearchParams } from 'next/navigation'
import { api, fetcher, getToken } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { apiBase, sectionLabels, teacherPhoto, type LandingContent, type LandingState, type TeacherProfile, type Graduate } from '@/lib/landing'
import Fenomen from '../../components/Fenomen'
import FenomenStory from '../../components/FenomenStory'
import FenomenSteps from '../../components/FenomenSteps'
import FenomenResults from '../../components/FenomenResults'
import FenomenTeachers from '../../components/FenomenTeachers'
import { Button, Card, Input, Modal } from '../../components/ui'
import GraduateEditor from './GraduateEditor'
import BranchEditor from './BranchEditor'
import ConsultationSettings from './ConsultationSettings'
import FAQEditor from './FAQEditor'
import LeadInbox from '../leads/LeadInbox'
import FenomenConsultation from '../../components/FenomenConsultation'
import FenomenBranch from '../../components/FenomenBranch'

const endpoint='/admin/landing'
const tabs=[['hero','Басты экран'],['stats','Статистика'],['results','Түлектердің нәтижелері'],['teachers','Мұғалімдер'],['branches','Филиалдар'],['leads','Өтінімдер'],['consultation','Тегін кеңес'],['sections','Бөлімдер'],['courses','Курстар мен тарифтер'],['reviews','Пікірлер'],['faq','Жиі қойылатын сұрақтар'],['contact','Байланыс']] as const
const newTeacher=():TeacherProfile=>({id:crypto.randomUUID(),full_name:'',display_name:'',subjects:'',years:null,qualification:'',education:'',achievements:'',method:'',founder:false,published:false,photo:null,crop_x:50,crop_y:35,zoom:100})
function move<T>(rows:T[],i:number,d:number){const next=[...rows];if(i+d>=0&&i+d<rows.length)[next[i],next[i+d]]=[next[i+d],next[i]];return next}

export default function LandingAdmin() {
 return <Suspense fallback={<p>Жүктелуде…</p>}><LandingAdminContent /></Suspense>
}
function LandingAdminContent(){
 const requestedTab=useSearchParams().get('tab')
 const {user}=useAuth()
 const {data,error,mutate}=useSWR<LandingState>(user?.role==='admin'?endpoint:null,fetcher,{revalidateOnFocus:false})
 const [draft,setDraft]=useState<LandingContent|null>(null)
 const [results,setResults]=useState<Graduate[]>([])
 const [revision,setRevision]=useState(0)
 const [selection,selectTab]=useState<{location:string|null;tab:string}>({location:null,tab:'hero'})
 const linkedTab=requestedTab==='leads'||requestedTab==='results'||requestedTab==='faq'?requestedTab:'hero'
 const tab=selection.location===requestedTab?selection.tab:linkedTab
 const setTab=(tab:string)=>selectTab({location:requestedTab,tab})
 const [faqOpened,setFaqOpened]=useState(requestedTab==='faq')
 const [editing,setEditing]=useState<TeacherProfile|null>(null)
 const [photos,setPhotos]=useState<Record<string,string>>({})
 const [search,setSearch]=useState('')
 const [subject,setSubject]=useState('')
 const [busy,setBusy]=useState(false)
 const [message,setMessage]=useState('')
 const [failure,setFailure]=useState('')
 const [preview,setPreview]=useState(false)
 const [mobile,setMobile]=useState(false)
 const [dark,setDark]=useState(false)
 const [confirm,setConfirm]=useState<'publish'|'discard'|number|null>(null)
 useEffect(()=>{if(data&&!draft){setDraft(data.draft);setResults(data.results);setRevision(data.revision)}},[data,draft])
 useEffect(()=>{
   const controller=new AbortController(), urls:string[]=[]
   let active=true
   const paths=[...new Set([...(draft?.teachers??[]),...(draft?.branches??[]),...(editing?[editing]:[]),...results].map(t=>t.photo).filter((p):p is string=>!!p&&p.startsWith('/public/')))]
   Promise.all(paths.map(async path=>{try{const response=await fetch(apiBase+path.replace('/public/','/admin/'),{headers:{Authorization:'Bearer '+getToken()},signal:controller.signal});if(!response.ok)return null;const url=URL.createObjectURL(await response.blob());if(!active){URL.revokeObjectURL(url);return null}urls.push(url);return [path,url]}catch{return null}})).then(values=>{if(active)setPhotos(Object.fromEntries(values.filter(Boolean) as string[][]))})
   return()=>{active=false;controller.abort();urls.forEach(URL.revokeObjectURL)}
 },[draft?.teachers,draft?.branches,editing?.photo,results])
 const dirty=!!draft&&!!data&&(JSON.stringify(draft)!==JSON.stringify(data.draft)||JSON.stringify(results)!==JSON.stringify(data.results))
 useEffect(()=>{function warn(e:BeforeUnloadEvent){if(dirty){e.preventDefault();e.returnValue=''}}window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty])
 async function perform(action:()=>Promise<LandingState>){setBusy(true);setFailure('');setMessage('');try{const result=await action();setDraft(result.draft);setResults(result.results);setRevision(result.revision);await mutate();setMessage('Сақталды.');setConfirm(null)}catch(err){setFailure(err instanceof Error?err.message:'Қате орын алды.')}finally{setBusy(false)}}
 async function save(){if(!draft)return;await perform(()=>api<LandingState>(endpoint+'/draft',{method:'PUT',body:{revision,content:draft,results,result_baseline:data?.live_results}}))}
 async function confirmAction(){if(!draft)return;const action=confirm;await perform(async()=>{let rev=revision;if(action==='publish'&&dirty){const saved=await api<LandingState>(endpoint+'/draft',{method:'PUT',body:{revision,content:draft,results,result_baseline:data?.live_results}});rev=saved.revision;setRevision(rev);await mutate()}return api<LandingState>(endpoint+(action==='publish'?'/publish':action==='discard'?'/discard':'/rollback/'+action),{body:{revision:rev}})})}
 async function upload(file?:File){if(!file||!editing)return;setBusy(true);setFailure('');try{const formData=new FormData();formData.append('photo',file);const result=await api<{photo:string}>(endpoint+'/media',{formData});setEditing(old=>old?{...old,photo:result.photo}:old)}catch(err){setFailure(err instanceof Error?err.message:'Фото жүктелмеді.')}finally{setBusy(false)}}
 if(user?.role!=='admin')return <p>Қолжетімділік жоқ.</p>
 if(error)return <p>Лендинг жүктелмеді. <Button onClick={()=>mutate()}>Қайталау</Button></p>
 if(!draft||!data)return <p>Жүктелуде…</p>
 const changed:string[]=(Object.keys(draft) as (keyof LandingContent)[]).filter(k=>JSON.stringify(draft[k])!==JSON.stringify(data.published[k]))
 if(JSON.stringify(results)!==JSON.stringify(data.live_results))changed.push('results')
 const updateTeacher=(value:TeacherProfile)=>setDraft({...draft,teachers:draft.teachers.some(t=>t.id===value.id)?draft.teachers.map(t=>t.id===value.id?value:t):[...draft.teachers,value]})
 const photo=(row:TeacherProfile)=>row.photo?(photos[row.photo]||teacherPhoto(row.photo)):undefined
 const previewRows=draft.teachers.filter(t=>t.published)
 return <div className="space-y-5">
  <header className="flex flex-wrap justify-between items-start gap-3"><div><h1 className="text-3xl font-bold">Лендинг</h1><p className="text-muted">Басты беттің мазмұнын басқару</p></div><div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={busy} onClick={save}>Жобаны сақтау</Button><Button variant="secondary" onClick={()=>setPreview(true)}>Алдын ала қарау</Button><Button disabled={busy} onClick={()=>setConfirm('publish')}>Жариялау</Button><Button variant="secondary" disabled={busy} onClick={()=>setConfirm('discard')}>Өзгерістерді қайтару</Button></div></header>
  {dirty&&<p className="text-amber-700">Сақталмаған өзгерістер бар.</p>}{message&&<p role="status" className="text-success">{message}</p>}{failure&&<p role="alert" className="text-danger">{failure}</p>}
  <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]"><Card className="p-3 flex lg:flex-col gap-1 overflow-x-auto h-fit">{tabs.map(([key,label])=><button type="button" key={key} className={'rounded-lg text-left px-3 py-2 whitespace-nowrap '+(tab===key?'bg-primary-soft text-primary font-bold':'hover:bg-surface-muted')} onClick={()=>{setTab(key);if(key==='faq')setFaqOpened(true)}}>{label}</button>)}</Card>
    <Card className="p-5 min-w-0">
      {tab==='hero'&&<div className="space-y-3"><h2 className="text-xl font-bold">Басты экран</h2>{([['title','Тақырып'],['second','Түсті тақырып'],['description','Сипаттама'],['trial_label','Тегін оқу батырмасы'],['courses_label','Курстар батырмасы']] as const).map(([k,label])=><label className="block" key={k}>{label}<Input value={draft.hero[k]} onChange={e=>setDraft({...draft,hero:{...draft.hero,[k]:e.target.value}})}/></label>)}<h3 className="font-bold">Телефон карточкалары</h3>{draft.hero.features.map((f,i)=><div key={i} className="grid grid-cols-2 gap-2"><Input aria-label={'Карточка '+(i+1)+' тақырыбы'} value={f[0]} onChange={e=>setDraft({...draft,hero:{...draft.hero,features:draft.hero.features.map((x,j)=>j===i?[e.target.value,x[1]]:x)}})}/><Input aria-label={'Карточка '+(i+1)+' мәтіні'} value={f[1]} onChange={e=>setDraft({...draft,hero:{...draft.hero,features:draft.hero.features.map((x,j)=>j===i?[x[0],e.target.value]:x)}})}/></div>)}</div>}
      {tab==='stats'&&<div className="space-y-4"><h2 className="text-xl font-bold">Статистика</h2>{draft.stats.map((row,i)=><div className="flex flex-wrap items-center gap-2 border-b border-border pb-3" key={i}><Input aria-label="Мән" type="number" value={row.value} onChange={e=>setDraft({...draft,stats:draft.stats.map((r,j)=>j===i?{...r,value:Number(e.target.value)}:r)})}/><Input aria-label="Жұрнақ" value={row.suffix} onChange={e=>setDraft({...draft,stats:draft.stats.map((r,j)=>j===i?{...r,suffix:e.target.value}:r)})}/><Input aria-label="Атауы" value={row.label} onChange={e=>setDraft({...draft,stats:draft.stats.map((r,j)=>j===i?{...r,label:e.target.value}:r)})}/><label><input type="checkbox" checked={row.published} onChange={e=>setDraft({...draft,stats:draft.stats.map((r,j)=>j===i?{...r,published:e.target.checked}:r)})}/> Көрсету</label><Button variant="secondary" onClick={()=>setDraft({...draft,stats:move(draft.stats,i,-1)})}>↑</Button><Button variant="secondary" onClick={()=>setDraft({...draft,stats:move(draft.stats,i,1)})}>↓</Button></div>)}</div>}
      {tab==='leads'&&<LeadInbox/>}
      <div hidden={tab!=='faq'}>{tab==='faq'||faqOpened?<FAQEditor whatsapp={data.published.consultation.whatsapp}/>:null}</div>
      {tab==='consultation'&&<ConsultationSettings value={draft.consultation} onChange={consultation=>setDraft({...draft,consultation})}/>}
      {tab==='branches'&&<BranchEditor rows={draft.branches} onChange={branches=>setDraft({...draft,branches})} photos={photos}/>}
      {tab==='results'&&<GraduateEditor rows={results} onChange={setResults} photos={photos}/>}
      {tab==='teachers'&&<div className="space-y-4"><div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-bold">Мұғалімдер</h2><Button onClick={()=>setEditing(newTeacher())}>+ Мұғалім қосу</Button></div><div className="flex gap-2"><Input placeholder="Аты бойынша іздеу" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Пән" value={subject} onChange={e=>setSubject(e.target.value)} className="border border-border rounded-lg p-2"><option value="">Барлығы</option>{[...new Set(draft.teachers.flatMap(t=>t.subjects.split(',').map(s=>s.trim()).filter(Boolean)))].map(s=><option key={s}>{s}</option>)}</select></div>{draft.teachers.filter(t=>t.full_name.toLowerCase().includes(search.toLowerCase())&&(!subject||t.subjects.split(',').map(s=>s.trim()).includes(subject))).map(t=><div key={t.id} className="flex flex-wrap gap-3 items-center border-b border-border pb-3">{photo(t)&&<img className="w-14 h-16 object-cover rounded-lg" src={photo(t)} alt=""/>}<div className="flex-1 min-w-40"><b>{t.full_name}</b><p className="text-sm text-muted">{t.subjects} {t.years!==null&&' · '+t.years+' жыл'} · {t.published?'Жарияланады':'Жасырын'}</p></div><div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" onClick={()=>setDraft({...draft,teachers:move(draft.teachers,draft.teachers.indexOf(t),-1)})}>↑</Button><Button variant="secondary" size="sm" onClick={()=>setDraft({...draft,teachers:move(draft.teachers,draft.teachers.indexOf(t),1)})}>↓</Button><Button variant="secondary" size="sm" onClick={()=>setEditing(t)}>Өңдеу</Button><Button variant="secondary" size="sm" onClick={()=>updateTeacher({...t,published:!t.published})}>{t.published?'Жасыру':'Жариялау'}</Button><Button variant="secondary" size="sm" onClick={()=>{if(window.confirm(t.full_name+' — жою керек пе?'))setDraft({...draft,teachers:draft.teachers.filter(r=>r.id!==t.id)})}}>Жою</Button></div></div>)}</div>}
      {tab==='sections'&&<div className="space-y-3"><h2 className="text-xl font-bold">Бөлімдер</h2>{draft.sections.map((s,i)=><div key={s.key} className="flex flex-wrap gap-2 items-center"><b className="flex-1">{sectionLabels[s.key]}</b><label><input type="checkbox" checked={s.published} onChange={e=>setDraft({...draft,sections:draft.sections.map((r,j)=>j===i?{...r,published:e.target.checked}:r)})}/> Көрсету</label><Button variant="secondary" onClick={()=>setDraft({...draft,sections:move(draft.sections,i,-1)})}>↑</Button><Button variant="secondary" onClick={()=>setDraft({...draft,sections:move(draft.sections,i,1)})}>↓</Button></div>)}</div>}
      {['courses','reviews','contact'].includes(tab)&&<div className="p-6"><h2 className="text-xl font-bold">{tabs.find(x=>x[0]===tab)?.[1]}</h2><p className="text-muted mt-3">Әзірленуде</p><p className="mt-2">Бұл бөлім кейін қосылады.</p></div>}
    </Card>
  </div>
  <Card className="p-5"><h2 className="font-bold mb-3">Жариялау тарихы</h2>{(data.history??[]).map(h=><div key={h.id} className="flex flex-wrap justify-between items-center gap-3 border-t border-border py-2"><span>{new Date(h.created_at).toLocaleString()} · {h.actor_name} · {h.changed_sections.join(', ')}</span><Button variant="secondary" size="sm" onClick={()=>setConfirm(h.id)}>Алдыңғы нұсқаға қайту</Button></div>)}</Card>
  {editing&&<Modal open closeDisabled={busy} title="Мұғалім · Өңдеу" onClose={()=>setEditing(null)}><div className="space-y-3">{([['full_name','Аты-жөні'],['display_name','Қысқа аты'],['subjects','Пәндер (үтір арқылы)'],['qualification','Біліктілігі'],['education','Білімі'],['achievements','Жетістіктері'],['method','Оқыту әдісі']] as const).map(([k,label])=><label className="block" key={k}>{label}<Input value={editing[k]} onChange={e=>setEditing({...editing,[k]:e.target.value})}/></label>)}<label>Тәжірибесі (жыл)<Input type="number" min={0} max={80} value={editing.years??''} onChange={e=>setEditing({...editing,years:e.target.value===''?null:Number(e.target.value)})}/></label><div className="border border-dashed border-border rounded-lg p-3" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void upload(e.dataTransfer.files[0])}}><label>Фото (JPG, PNG, WebP, 5 МБ)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>upload(e.target.files?.[0])}/></label>{photo(editing)&&<div className="w-36 h-48 overflow-hidden rounded-xl"><img className="w-full h-full object-cover" src={photo(editing)} alt="Алдын ала қарау" style={{objectPosition:editing.crop_x+'% '+editing.crop_y+'%',transform:'scale('+editing.zoom/100+')',transformOrigin:editing.crop_x+'% '+editing.crop_y+'%'}}/></div>}{([['crop_x','Көлденең'],['crop_y','Тік'],['zoom','Масштаб']] as const).map(([k,label])=><label className="block" key={k}>{label}: {editing[k]}<input className="w-full" type="range" min={k==='zoom'?100:0} max={k==='zoom'?250:100} value={editing[k]} onChange={e=>setEditing({...editing,[k]:Number(e.target.value)})}/></label>)}<Button variant="secondary" onClick={()=>setEditing({...editing,crop_x:50,crop_y:35,zoom:100})}>Қалпына келтіру</Button></div><label className="block"><input type="checkbox" checked={editing.founder} onChange={e=>setEditing({...editing,founder:e.target.checked})}/> Мектеп құрылтайшысы</label><label className="block"><input type="checkbox" checked={editing.published} onChange={e=>setEditing({...editing,published:e.target.checked})}/> Сайтта көрсету</label>{failure&&<p role="alert">{failure}</p>}<Button disabled={busy||!editing.full_name.trim()||!editing.display_name.trim()} onClick={()=>{updateTeacher(editing);setEditing(null)}}>Дайын</Button></div></Modal>}
  {preview&&<Modal open wide title="Алдын ала қарау" onClose={()=>setPreview(false)}><div className="flex gap-2 mb-3"><Button variant="secondary" onClick={()=>setMobile(!mobile)}>{mobile?'Компьютер':'Телефон'}</Button><Button variant="secondary" onClick={()=>setDark(!dark)}>{dark?'Жарық':'Қараңғы'}</Button></div><div className="overflow-auto"><div style={{width:mobile?'min(390px,100%)':'100%',margin:'auto'}}>{draft.sections.filter(s=>s.published).map(s=><div key={s.key}>{s.key==='hero'?<Fenomen config={draft.hero} stats={draft.stats} mobile={mobile} darkOverride={dark} onThemeChange={setDark}/>:s.key==='story'?<FenomenStory dark={dark}/>:s.key==='steps'?<FenomenSteps dark={dark}/>:s.key==='results'?<FenomenResults dark={dark} rows={results.filter(r=>r.published)} photos={photos}/>:<FenomenTeachers rows={previewRows} dark={dark} photos={photos}/>}</div>)}<FenomenBranch rows={draft.branches.filter(b=>b.published)} dark={dark} photos={photos}/>{draft.consultation.enabled&&<FenomenConsultation config={draft.consultation} dark={dark} preview/>}</div></div></Modal>}
  {confirm!==null&&<Modal open closeDisabled={busy} title={confirm==='publish'?'Өзгерістерді жариялау':confirm==='discard'?'Өзгерістерді қайтару':'Алдыңғы нұсқаны қалпына келтіру'} onClose={()=>setConfirm(null)}><p>{confirm==='publish'?'Өзгерген бөлімдер: '+changed.map(k=>k==='consultation'?'Тегін кеңес':k==='branches'?'Филиалдар':k==='stats'?'Статистика':k==='sections'?'Бөлімдер':sectionLabels[k as keyof typeof sectionLabels]??k).join(', '):'Бұл әрекетті растайсыз ба?'}</p>{failure&&<p role="alert">{failure}</p>}<div className="flex gap-2 mt-4"><Button variant="secondary" disabled={busy} onClick={()=>setConfirm(null)}>Бас тарту</Button><Button disabled={busy} onClick={confirmAction}>Растау</Button></div></Modal>}
 </div>
}
