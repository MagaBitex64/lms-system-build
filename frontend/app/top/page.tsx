'use client'

import { Fragment, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Award, ChevronDown, ClipboardCheck, Trophy, Users, TrendingUp } from 'lucide-react'
import { formatDate } from '@/lib/date'
import { fetcher } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { SUBJECT_NAMES } from '@/lib/ent'
import { Button, ErrorState, Field, Input, ProgressBar, Select, Spinner, cx } from '@/components/ui'
import styles from './top.module.css'

type SubjectScore = {subject:string;label:string;score:number;max_score:number;percentage:number}
type RankingItem = {rank:number;attempt_id:number|null;student_id:number;full_name:string;score:number;max_score:number;percentage:number;attempt_number:number;attempt_count:number;submitted_at:string|null;variant_title?:string|null;subjects:SubjectScore[];groups:string[]}
type Personal = {rank:number;best_score:number;attempt_count:number;recent_score:number;previous_score:number|null}
type RankingGroup = {subject?:string;label:string;max_score:number;participant_count:number;completed_attempt_count:number;average_score:number|null;best_score:number|null;matching_count:number;personal:Personal|null;items:RankingItem[]}
type LeaderboardData = {general:RankingGroup;subjects:RankingGroup[];limit:number;groups:Array<{id:number;code:string;title:string}>}
const number = (value: number | null | undefined) => value == null ? '—' : new Intl.NumberFormat('kk-KZ',{maximumFractionDigits:2}).format(value)

export default function TopPage() {
  const {user} = useAuth()
  const [selected,setSelected]=useState('general')
  const [mode,setMode]=useState<'best'|'attempts'>('best')
  const [period,setPeriod]=useState('all')
  const [group,setGroup]=useState('')
  const [query,setQuery]=useState('')
  const [history,setHistory]=useState<{id:number;name:string}|null>(null)
  const [page,setPage]=useState(1)
  const [expanded,setExpanded]=useState<number|null>(null)
  const params=new URLSearchParams({mode,period,category:selected,page:String(page)})
  if(group)params.set('group_id',group)
  if(query.trim())params.set('q',query.trim())
  if(history)params.set('student_id',String(history.id))
  const {data,error,isLoading}=useSWR<LeaderboardData>(`/ent-trial/leaderboard?${params}`,fetcher)
  const current=selected==='general'?data?.general:data?.subjects.find(item=>item.subject===selected)
  function reset(change:()=>void){change();setPage(1);setExpanded(null);setHistory(null)}
  function showHistory(item:RankingItem){setMode('attempts');setHistory({id:item.student_id,name:item.full_name});setQuery('');setPage(1);setExpanded(null)}
  const personal=current?.personal
  const difference=personal&&personal.previous_score!=null?personal.recent_score-personal.previous_score:null
  const scoreWithMax=(value:number|null|undefined)=>value==null?'—':`${number(value)} / ${current?.max_score??'—'}`
  const podium=mode==='best'&&!query.trim()&&!history&&page===1?current?.items.slice(0,3)??[]:[]
  return <div className={styles.page}>
    <header className={styles.banner}><div><p className={styles.eyebrow}>РЕЙТИНГ</p><h1>Топ-100</h1><p className={styles.explanation}>ҰБТ нәтижелері бойынша үздік оқушылар мен жеке жетістіктер.</p></div><TrophyArt/></header>
    <div className={styles.filterPanel}>
      <div className="flex flex-wrap items-center gap-2" aria-label="Рейтинг түрі">
        <Button aria-pressed={mode==='best'} variant={mode==='best'?'primary':'outline'} onClick={()=>reset(()=>setMode('best'))}>Үздік оқушылар</Button>
        <Button aria-pressed={mode==='attempts'} variant={mode==='attempts'?'primary':'outline'} onClick={()=>reset(()=>setMode('attempts'))}>Барлық нәтижелер</Button>
      </div>
      <div className={styles.filters}>
        <Field label="Пән"><Select value={selected} onChange={e=>reset(()=>setSelected(e.target.value))}><option value="general">Жалпы ҰБТ · 140 балл</option>{Object.entries(SUBJECT_NAMES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</Select></Field>
        <Field label="Кезең"><Select value={period} onChange={e=>reset(()=>setPeriod(e.target.value))}><option value="all">Барлық уақыт</option><option value="week">Осы апта</option><option value="month">Осы ай</option></Select></Field>
        <Field label="Топ"><Select value={group} onChange={e=>reset(()=>setGroup(e.target.value))}><option value="">Барлық топтар</option>{data?.groups.map(g=><option key={g.id} value={g.id}>{g.code} — {g.title}</option>)}</Select></Field>
        <Field label="Оқушыны іздеу"><Input maxLength={200} value={query} placeholder="Аты-жөні" onChange={e=>reset(()=>setQuery(e.target.value))}/></Field>
      </div>
      {history&&<div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><strong>{history.name} — әрекеттер тарихы</strong><Button size="sm" variant="outline" onClick={()=>reset(()=>setMode('best'))}>Рейтингке қайту</Button></div>}
    </div>
    {isLoading?<Spinner/>:error?<ErrorState message={error.message}/>:current&&<>
      <div className={styles.kpis}>
        {[
          {label:'Қатысушылар',value:number(current.participant_count),hint:'Бірегей оқушылар',Icon:Users},
          {label:'Тапсырылған тесттер',value:number(current.completed_attempt_count),hint:'Аяқталған әрекеттер',Icon:ClipboardCheck},
          {label:'Орташа ұпай',value:scoreWithMax(current.average_score),hint:'Аяқталған әрекеттер бойынша',Icon:TrendingUp},
          {label:'Үздік нәтиже',value:scoreWithMax(current.best_score),hint:'Ең жоғары нақты нәтиже',Icon:Award},
        ].map(({label,value,hint,Icon},index)=><div className={styles.kpi} key={label}><span className={cx(styles.kpiIcon,styles[`tone${index}`])}><Icon size={22}/></span><div className="min-w-0"><p>{label}</p><strong>{value}</strong><small>{hint}</small></div></div>)}
      </div>
      {user?.role==='student'&&<section className={styles.personal}><h2>Менің жетістіктерім</h2><div className={styles.personalGrid}>
        <div><span>Менің орным</span><strong>{personal?`${personal.rank} / ${current.participant_count}`:'—'}</strong></div>
        <div><span>Үздік нәтижем</span><strong>{scoreWithMax(personal?.best_score)}</strong></div>
        <div><span>Менің прогресім</span><strong>{difference==null?'—':`${difference>0?'+':''}${number(difference)} балл`}</strong><small>Соңғы екі нәтиже бойынша</small></div>
        </div></section>}
      {podium.length>0&&<section className={styles.podium} aria-label="Үздік үш оқушы">{podium.map(item=><div key={item.student_id} className={cx(styles.podiumCard,styles[`place${item.rank}`])}><span className={styles.medal}><Trophy size={22}/></span><span className="text-xs font-semibold">{item.rank}-орын</span><strong>{item.full_name}</strong><b>{number(item.score)} / {item.max_score}</b><small>{item.attempt_count} әрекет</small></div>)}</section>}
      <section className={styles.leaderboard} aria-labelledby="ranking-title">
        <div className={styles.listHeading}><h2 id="ranking-title">{current.label}</h2><p>{mode==='best'?'Әр оқушының ең жоғары нәтижесі.':'Барлық аяқталған әрекеттер.'} Ұпай тең болса, ертерек тіркелген әрекет бірінші көрсетіледі.</p></div>
        {current.items.length===0?<div className={styles.empty}><Trophy size={24}/><div><strong>Әзірге нәтиже жоқ</strong><p>Таңдалған сүзгілер бойынша аяқталған әрекет табылмады.</p></div></div>:<>
          <div className={styles.tableWrap} role="region" aria-label="Рейтинг кестесі" tabIndex={0}><table className={styles.table}><caption className="sr-only">{current.label}</caption>
            <thead><tr><th scope="col">#</th><th scope="col">Оқушы</th><th scope="col">Топ</th><th scope="col">Әрекеттер</th><th scope="col">Нәтиже</th><th scope="col">Мәліметтер</th></tr></thead>
            <tbody>{current.items.map(item=>{const detailed=item.attempt_id!=null;const open=detailed&&expanded===item.attempt_id;const key=item.attempt_id??`${item.student_id}-${item.rank}`;return <Fragment key={key}>
              <tr className={cx(styles.row,open&&styles.expandedRow,user?.id===item.student_id&&styles.ownRow)}>
                <td><span className={cx(styles.rank,item.rank===1&&styles.gold,item.rank>1&&item.rank<=3&&styles.topRank)}>{item.rank}</span></td>
                <td><span className={styles.student}>{item.full_name}{user?.id===item.student_id&&<small className="text-primary">Сіз</small>}</span>{detailed&&item.variant_title&&<small className="text-muted">{item.variant_title}</small>}</td>
                <td className={styles.exam}>{item.groups.join(', ')||'—'}</td><td className={styles.attempts}>{mode==='attempts'&&`${item.attempt_number} / `}{item.attempt_count}</td>
                <td className={styles.score}><strong>{number(item.score)} / {item.max_score}</strong><small>{number(item.percentage)}%</small></td>
                <td>{detailed&&<div className="flex flex-wrap items-center gap-1"><button className={styles.expandButton} aria-label={`${item.full_name}: мәліметтер`} aria-expanded={open} onClick={()=>setExpanded(open?null:item.attempt_id)}><ChevronDown size={19} className={open?styles.chevronOpen:undefined}/></button>{!history&&<Button size="sm" variant="ghost" onClick={()=>showHistory(item)}>Тарихы</Button>}</div>}</td>
              </tr>{open&&<tr className={styles.details}><td colSpan={6}><div className={styles.detailsContent}><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold">Пәндер бойынша нәтиже</h3><p className="text-xs text-muted">{item.submitted_at?formatDate(item.submitted_at):'—'}</p></div>{user?.role==='admin'&&<Button asChild size="sm" variant="outline"><Link href={`/ent-trial/admin/attempts/${item.attempt_id}/result`}>Жауаптарды көру</Link></Button>}</div>{item.subjects.length?<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{item.subjects.map(part=><div key={part.subject} className="rounded-xl border border-border bg-surface p-3"><div className="mb-2 flex justify-between gap-2 text-sm"><strong>{part.label}</strong><strong className="text-primary">{part.score} / {part.max_score}</strong></div><ProgressBar value={part.percentage}/></div>)}</div>:<p className="text-sm text-muted">Пәндер бойынша мәлімет сақталмаған.</p>}</div></td></tr>}
              </Fragment>})}</tbody></table></div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted"><span>{(page-1)*100+1}–{Math.min(page*100,current.matching_count)} / {!history&&!query.trim()&&mode==='best'?Math.min(current.matching_count,100):current.matching_count}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={page===1} onClick={()=>{setPage(p=>p-1);setExpanded(null)}}>Алдыңғы</Button><Button size="sm" variant="outline" disabled={page*100>=current.matching_count||(!history&&!query.trim()&&mode==='best')} onClick={()=>{setPage(p=>p+1);setExpanded(null)}}>Келесі</Button></div></div>
        </>}
      </section>
    </>}
  </div>
}

function TrophyArt() {
  return <svg className={styles.trophy} viewBox="0 0 280 220" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="rating-gold" x1="0" x2="1"><stop stopColor="#e7a126" /><stop offset=".3" stopColor="#ffe99b" /><stop offset=".58" stopColor="#ffc949" /><stop offset="1" stopColor="#df8c12" /></linearGradient>
      <linearGradient id="rating-podium" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#b9e4f6" /></linearGradient>
    </defs>
    <ellipse cx="153" cy="203" rx="94" ry="9" fill="#73bcd4" opacity=".14" />
    <path d="M25 161C-1 113 44 57 112 51s119 24 141 72" fill="none" stroke="#b1e9f9" strokeWidth="12" opacity=".65" />
    <path d="M76 40h-25v26c0 32 25 45 46 43M189 40h25v26c0 32-25 45-46 43" fill="none" stroke="url(#rating-gold)" strokeWidth="10" />
    <path d="M75 30h115l-7 50c-4 28-23 43-49 43S89 108 84 80Z" fill="url(#rating-gold)" />
    <ellipse cx="133" cy="30" rx="57" ry="6" fill="#ffedb1" />
    <path d="M125 120h19v28l17 12h-53l17-12Z" fill="url(#rating-gold)" /><rect x="105" y="157" width="59" height="11" rx="4" fill="url(#rating-gold)" />
    <path d="M92 174h84v19H92Z" fill="url(#rating-podium)" /><path d="M80 193h108v12H80Z" fill="url(#rating-podium)" />
    <path d="m230 38 4 11 12 4-12 4-4 11-4-11-12-4 12-4ZM39 95l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#fff" />
  </svg>
}
