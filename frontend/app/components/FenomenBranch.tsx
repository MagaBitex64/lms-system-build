'use client'

import { useEffect, useState } from 'react'
import { Clock3, MessageCircle, Navigation } from 'lucide-react'
import { branchOpen, routeLink, scheduleLabel, whatsappLink, type Branch } from '@/lib/branches'
import { teacherPhoto } from '@/lib/landing'
import BranchMap from './BranchMap'
import styles from './fenomen-branch.module.css'

export default function FenomenBranch({rows,dark,photos={}}:{rows:Branch[];dark:boolean;photos?:Record<string,string>}){
  const [selection,setSelection]=useState<string|null>(null)
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{const update=()=>setNow(new Date());const timer=setInterval(update,60000);document.addEventListener('visibilitychange',update);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)}},[])
  const branch=rows.find(row=>row.id===selection)??rows[0]
  if(!branch)return null
  const status=branchOpen(branch,now)
  const heading=rows.length>1?'Филиалдарымыз':branch.heading
  const split=heading.lastIndexOf(' ')
  const whatsapp=whatsappLink(branch)
  return <section id="branch" aria-labelledby="branch-title" data-theme={dark?'dark':'light'} className={styles.section}>
    <div className={styles.inner}><div className={styles.heading}><h2 id="branch-title">{split>0?<>{heading.slice(0,split)} <em>{heading.slice(split+1)}</em></>:<em>{heading}</em>}</h2>{rows.length>1&&<select aria-label="Филиалды таңдаңыз" value={branch.id} onChange={e=>setSelection(e.target.value)}>{rows.map(row=><option key={row.id} value={row.id}>{row.city}, {row.address}</option>)}</select>}</div>
    <div className={styles.showcase}><BranchMap branches={rows} selected={branch} dark={dark} onSelect={setSelection}/>
      <article className={styles.card} key={branch.id}>{branch.photo&&<img src={photos[branch.photo]||teacherPhoto(branch.photo)} alt={`${branch.city} Fenomen`} loading="lazy" className={styles.photo}/>}
        <div className={styles.copy}><div className={styles.meta}><strong>{branch.city}</strong>{status!==null&&<span className={`${styles.status} ${status?styles.open:styles.closed}`}><i/>{status?'Қазір ашық':'Қазір жабық'}</span>}</div><h3>{branch.address}</h3>{branch.hours&&<p className={styles.hours}><Clock3 size={18}/><span>{scheduleLabel(branch.hours)}</span></p>}</div>
        <div className={styles.actions}><a className={styles.route} href={routeLink(branch)} target="_blank" rel="noopener noreferrer"><Navigation size={18}/> Бағыт құру</a>{whatsapp&&<a className={styles.whatsapp} href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={19}/> WhatsApp-қа жазу</a>}</div>
      </article>
    </div></div>
  </section>
}
