'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import useSWR from 'swr'
import { fetcher } from '@/lib/api'
import { resultPhoto, type StudentResult } from '@/lib/student-results'
import styles from './fenomen-results.module.css'

export default function FenomenResults({ dark, rows, photos }: { dark: boolean; rows?:StudentResult[]; photos?:Record<string,string> }) {
  const { data: fetched, error, mutate } = useSWR<StudentResult[]>(rows?null:'/public/student-results', fetcher, { revalidateOnFocus: true })
  const data = rows ?? fetched
  const [selected, setSelected] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const index = Math.max(0, data?.findIndex(row => row.id === selected) ?? 0)
  const result = data?.[index]

  useEffect(() => {
    const row = strip.current
    const button = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (row && button) row.scrollTo({ left: button.offsetLeft - row.offsetLeft - (row.clientWidth - button.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [result?.id])

  function move(direction: number) {
    if (data?.length) setSelected(data[(index + direction + data.length) % data.length].id)
  }

  if (data && !data.length && !error) return <span id="results" aria-hidden="true" />
  return <section id="results" data-theme={dark ? 'dark' : 'light'} className={styles.section} aria-labelledby="student-results-title">
    <div className={styles.inner}>
      <h2 id="student-results-title">Түлектеріміздің <em>нәтижелері</em></h2>
      {!result ? <div className={styles.loading} role="status">{error ? <>Нәтижелерді жүктеу мүмкін болмады. <button type="button" onClick={() => mutate()}>Қайта жүктеу</button></> : 'Нәтижелер жүктелуде…'}</div> : <div className={styles.showcase}>
        <div className={styles.hero} onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }} onTouchCancel={() => { touch.current = null }} onTouchEnd={e => {
          const start = touch.current; touch.current = null
          if (!start) return
          const end = e.changedTouches[0], x = end.clientX - start.x
          if (Math.abs(x) > 45 && Math.abs(x) > 1.5 * Math.abs(end.clientY - start.y)) move(x < 0 ? 1 : -1)
        }}>
          <div key={result.id} className={styles.copy}>
            <div className={styles.score}>{result.score}<span>балл</span></div>
            <h3>{result.full_name}</h3><p className={styles.subject}>{result.subjects}</p>
            {(result.initial_score !== null || result.university || result.major) && <p className={styles.extra}>{[result.initial_score !== null ? `Бастапқы нәтиже: ${result.initial_score} балл` : '', result.university, result.major].filter(Boolean).join(' · ')}</p>}
            {result.quote && <blockquote>«{result.quote}»</blockquote>}
          </div>
          <div key={`photo-${result.id}`} className={styles.portrait}>
            <svg className={styles.orbit} aria-hidden="true" viewBox="-420 -300 840 600"><g fill="none" stroke="#a7efff" strokeOpacity=".18" transform="rotate(-29)">{Array.from({length:8},(_,j)=><ellipse key={j} rx={355+j*18} ry={97+j*12}/>)}<circle cx="-355" cy="0" r="7" fill="#ffce26"/><circle cx="320" cy="-98" r="5" fill="#b2f3ff"/></g></svg>
            <div className={styles.crop}><img src={photos?.[result.photo??'']||resultPhoto(result.photo)} alt={result.full_name} style={{objectPosition:`${result.crop_x??50}% ${result.crop_y??28}%`,transform:`scale(${(result.zoom??100)/100})`,transformOrigin:`${result.crop_x??50}% ${result.crop_y??28}%`}} /></div>
          </div>
        </div>
        {data && data.length > 1 && <div className={styles.strip}>
          <div ref={strip} className={styles.tabs} aria-label="Түлекті таңдаңыз" onKeyDown={e => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault(); const next = (index + (e.key === 'ArrowLeft' ? -1 : 1) + data.length) % data.length
            setSelected(data[next].id); strip.current?.querySelectorAll('button')[next]?.focus({preventScroll:true})
          }}>{data.map(row => <button type="button" key={row.id} aria-pressed={row.id === result.id} aria-label={`${row.full_name}, ${row.score} балл`} className={styles.person} onClick={() => setSelected(row.id)}><img src={photos?.[row.photo??'']||resultPhoto(row.photo)} alt="" /><span>{row.full_name.split(' ').at(-1)}<small>{row.score} балл</small></span></button>)}</div>
          <div className={styles.controls}><button type="button" aria-label="Алдыңғы нәтиже" onClick={() => move(-1)}><ArrowLeft size={21}/></button><button type="button" aria-label="Келесі нәтиже" onClick={() => move(1)}><ArrowRight size={21}/></button></div>
        </div>}
      </div>}
    </div>
  </section>
}
