'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, X } from 'lucide-react'
import { teacherPhoto, type TeacherProfile } from '@/lib/landing'
import styles from './fenomen-teachers.module.css'

export function cropStyle(teacher: TeacherProfile): CSSProperties {
  return {'--x': teacher.crop_x+'%', '--y':teacher.crop_y+'%', '--z':teacher.zoom/100} as CSSProperties
}

export default function FenomenTeachers({rows,dark,photos={}}:{rows:TeacherProfile[];dark:boolean;photos?:Record<string,string>}) {
  const [filter,setFilter]=useState('')
  const [profile,setProfile]=useState<TeacherProfile|null>(null)
  const track=useRef<HTMLDivElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const [arrows,setArrows]=useState({prev:false,next:false})
  const subjects=[...new Set(rows.flatMap(t=>t.subjects.split(',').map(x=>x.trim()).filter(Boolean)))]
  const visible=rows.filter(t=>!filter||t.subjects.split(',').map(x=>x.trim()).includes(filter))
  function sync(){const el=track.current;if(el)setArrows({prev:el.scrollLeft>3,next:el.scrollLeft+el.clientWidth<el.scrollWidth-3})}
  useEffect(()=>{const el=track.current;if(!el)return;sync();const observer=new ResizeObserver(sync);observer.observe(el);return()=>observer.disconnect()},[filter,rows.length])
  useEffect(()=>{if(profile&&!dialog.current?.open)dialog.current?.showModal()},[profile])
  useEffect(()=>{if(filter&&!subjects.includes(filter))setFilter('')},[subjects.join('|'),filter])
  const src=(t:TeacherProfile)=>t.photo?(photos[t.photo]||teacherPhoto(t.photo)):undefined
  function move(direction:number){const el=track.current,card=el?.firstElementChild as HTMLElement|undefined;if(el&&card)el.scrollBy({left:direction*(card.offsetWidth+parseFloat(getComputedStyle(el).gap)),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
  if(!rows.length)return <span id="teachers" />
  return <section id="teachers" data-theme={dark?'dark':'light'} className={styles.section}>
    <div className={styles.gallery}><h2>Сенің болашақ <em>ұстаздарың</em></h2>
      <div className={styles.rail}><div className={styles.filters} aria-label="Пәндер">{['',...subjects].map(s=><button type="button" key={s} aria-pressed={filter===s} onClick={()=>{setFilter(s);track.current?.scrollTo({left:0,behavior:'instant'})}}>{s||'Барлығы'}</button>)}</div><div className={styles.tools}><button type="button" className={styles.round} disabled={!arrows.prev} aria-label="Алдыңғы мұғалім" onClick={()=>move(-1)}><ArrowLeft/></button><button type="button" className={styles.round} disabled={!arrows.next} aria-label="Келесі мұғалім" onClick={()=>move(1)}><ArrowRight/></button></div></div>
      <div className={styles.track} ref={track} onScroll={sync}>{visible.map(t=><button type="button" className={styles.card} key={t.id} style={cropStyle(t)} onClick={()=>setProfile(t)} aria-label={t.full_name+' · '+t.subjects}>{src(t)&&<img src={src(t)} alt=""/>}<span className={styles.caption}><span className={styles.capline}>{t.subjects}{t.years!==null&&<><i/>{t.years} жыл</>}</span><b>{t.display_name}</b>{t.qualification&&<small>{t.qualification}</small>}</span><span className={styles.launch}><ArrowUpRight/></span>{t.founder&&<span className={styles.badge}>Мектеп құрылтайшысы</span>}</button>)}</div>
    </div>
    <dialog className={styles.profile} ref={dialog} onClose={()=>setProfile(null)} onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}} aria-label={profile?.full_name}>{profile&&<><button className={styles.close} type="button" aria-label="Жабу" onClick={()=>dialog.current?.close()}><X/></button><div className={styles.photo} style={cropStyle(profile)}>{src(profile)&&<img src={src(profile)} alt={profile.full_name}/>}</div><div><small>{profile.subjects}</small><h2>{profile.full_name}</h2>{profile.years!==null&&<strong>{profile.years} жыл тәжірибе</strong>}{[profile.founder?'Мектеп құрылтайшысы':'',profile.qualification,profile.education,profile.achievements,profile.method].filter(Boolean).map((value,i)=><p key={i}>{value}</p>)}</div></>}</dialog>
  </section>
}
