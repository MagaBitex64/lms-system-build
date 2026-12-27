'use client'

import { useId, useState, type PointerEvent } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Expand } from 'lucide-react'
import { count, dayLabel, type Activity, type Analytics } from '@/lib/admin-overview'
import { Modal } from '@/components/ui'
import styles from './admin-home.module.css'

function coordinates(values: number[], width: number, height: number, left = 0, top = 0, maximum = Math.max(1, ...values)) {
  return values.map((value, index) => [left + width * index / Math.max(1, values.length - 1), top + height * (1 - value / maximum)])
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2 || !values.some(Boolean)) return null
  const points = coordinates(values, 98, 33, 1, 2).map(p => p.join(',')).join(' ')
  return <svg className={styles.spark} viewBox="0 0 100 38" aria-hidden="true">
    <polygon points={`1,38 ${points} 99,38`} fill="var(--dash-chart)" opacity=".08" />
    <polyline points={points} fill="none" stroke="var(--dash-chart)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
  </svg>
}

export function ActivityChart({ rows }: { rows: Activity[] }) {
  const id = useId()
  const [detail, setDetail] = useState(false)
  const [point, setPoint] = useState<number | null>(null)
  const sample = point === null ? undefined : rows[point]
  const max = Math.max(0, ...rows.flatMap(row => [row.current, row.previous]))
  const unit = Math.pow(10, Math.floor(Math.log10(Math.max(1, max / 4))))
  const tick = Math.max(1, Math.ceil(max / 4 / unit) * unit)
  const highest = tick * 4
  const current = coordinates(rows.map(row => row.current), 552, 158, 42, 11, highest)
  const previous = coordinates(rows.map(row => row.previous), 552, 158, 42, 11, highest)
  const points = current.map(p => p.join(',')).join(' ')
  const markers = [...new Set(Array.from({ length: 5 }, (_, i) => Math.round(i * (rows.length - 1) / 4)))]
  function selectPoint(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - box.left) * 610 / box.width
    setPoint(Math.max(0, Math.min(rows.length - 1, Math.round((x - 42) * (rows.length - 1) / 552))))
  }
  return <>
    <div className={styles.row}><h2>Оқушылар белсенділігі</h2>
      <button type="button" className={styles.link} onClick={() => setDetail(true)} aria-label="Белсенділік кестесі"><Expand size={16} /></button>
    </div>
    {max === 0 ? <p className={styles.empty}>Таңдалған кезеңдерде оқу әрекеті тіркелмеген.</p> : <>
      <div className={styles.legend}><span><i />Таңдалған кезең</span><span><i />Алдыңғы кезең</span></div>
      <div className={styles.plot} onPointerLeave={() => setPoint(null)}>
        <svg viewBox="0 0 610 205" role="img" aria-label="Кезеңдер бойынша оқу белсенділігі" preserveAspectRatio="none"
          onPointerDown={selectPoint} onPointerMove={selectPoint}>
          <defs><linearGradient id={id} x2="0%" y2="100%"><stop stopColor="var(--dash-chart)" stopOpacity=".2" /><stop offset="1" stopColor="var(--dash-chart)" stopOpacity=".02" /></linearGradient></defs>
          {[0,1,2,3,4].map(index => {
            const y = 11 + 158 * index / 4
            return <g key={index}><text x="34" y={y+4} textAnchor="end">{count(highest - tick * index)}</text><path d={`M42 ${y}H594`} stroke="var(--dash-line)" /></g>
          })}
          <polygon points={`42,169 ${points} 594,169`} fill={`url(#${id})`} />
          <polyline points={previous.map(p => p.join(',')).join(' ')} fill="none" stroke="var(--dash-prior)" strokeDasharray="4 4" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <polyline points={points} fill="none" stroke="var(--dash-chart)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {markers.map(index => <text key={index} x={current[index][0]} y="192" textAnchor={index === 0 ? 'start' : index === rows.length-1 ? 'end' : 'middle'}>{dayLabel(rows[index].date)}</text>)}
          {sample && point !== null && <circle cx={current[point][0]} cy={current[point][1]} r="4" fill="var(--dash-chart)" />}
        </svg>
        <input className={styles.chartControl} type="range" aria-label="Кезең күнін таңдау" min="0" max={rows.length - 1} value={point ?? 0}
          aria-valuetext={sample ? dayLabel(sample.date) : dayLabel(rows[0].date)}
          onFocus={() => setPoint(point ?? 0)} onBlur={() => setPoint(null)} onChange={event => setPoint(Number(event.target.value))} />
        {sample && <div className={styles.tip} role="status">
          <strong>{dayLabel(sample.date)} · {count(sample.current)}</strong>
          <span>Алдыңғы кезең · {dayLabel(sample.previous_date)} · {count(sample.previous)}</span>
        </div>}
      </div>
    </>}
    {detail && <Modal open title="Оқушылар белсенділігі" onClose={() => setDetail(false)}>
      <p className={styles.muted}>Әр аралықтағы бірегей оқушылар</p>
      <table className={styles.table}><thead><tr><th>Күні</th><th>Оқушылар</th><th>Алдыңғы кезең</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.date}><td>{dayLabel(row.date)}</td><td>{count(row.current)}</td><td>{dayLabel(row.previous_date)} · {count(row.previous)}</td></tr>)}</tbody>
      </table>
    </Modal>}
  </>
}

const colors = ['#007894','#4abcae','#e7af18','#9c84e2','#7894a8']

export function CourseChart({ data }: { data: Analytics }) {
  const [highlight, setHighlight] = useState<number | null>(null)
  const [others, setOthers] = useState(false)
  const { courses, participations } = data
  const shown = courses.slice(0, 4)
  const rest = participations - shown.reduce((sum, course) => sum + course.count, 0)
  const segments = rest ? [...shown, { id: -1, title: 'Басқа', count: rest }] : shown
  const selected = segments.find(item => item.id === highlight)
  return <>
    <div className={styles.row}><h2>Курстар бойынша</h2><Link className={styles.link} href="/courses" aria-label="Курстар каталогы"><ArrowUpRight size={17} /></Link></div>
    <svg className={styles.ring} viewBox="0 0 180 180" role="group" aria-label="Курс пен оқушының бірегей жұптары" onPointerLeave={() => setHighlight(null)}>
      <circle cx="90" cy="90" r="70" fill="none" stroke="var(--dash-line)" strokeWidth="17" />
      {segments.map((item, index) => {
        const length = 100 * item.count / participations
        const start = 100 * segments.slice(0, index).reduce((sum, segment) => sum + segment.count, 0) / participations
        const arc = <circle cx="90" cy="90" r="70" fill="none" stroke={colors[index]} strokeWidth="17" pathLength="100"
          strokeDasharray={`${Math.max(0.2, length - (segments.length === 1 ? 0 : .65))} 100`} strokeDashoffset={-start}
          transform="rotate(-90 90 90)" opacity={selected && selected.id !== item.id ? .3 : 1} />
        return item.id === -1
          ? <g role="button" tabIndex={0} aria-label={item.title} key={item.id} onPointerEnter={() => setHighlight(item.id)}
            onFocus={() => setHighlight(item.id)} onBlur={() => setHighlight(null)} onClick={() => setOthers(true)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOthers(true) } }}>{arc}</g>
          : <Link href={`/courses/${item.id}`} key={item.id} aria-label={item.title} onPointerEnter={() => setHighlight(item.id)}
            onFocus={() => setHighlight(item.id)} onBlur={() => setHighlight(null)}>{arc}</Link>
      })}
      <text x="90" y="91" textAnchor="middle" className={styles.ringValue}>{count(selected?.count ?? participations)}</text>
      <text x="90" y="111" textAnchor="middle" className={styles.ringCaption}>Қатысулар</text>
    </svg>
    {segments.length ? <div className={styles.courseList} title="Бір оқушы бірнеше курсқа қатыса алады.">
      {segments.map((item, index) => {
        const inner = <><i style={{ background: colors[index] }} /><span>{item.title}</span><b>{count(item.count)}</b><small>{Math.round(100 * item.count / participations)}%</small></>
        const hovering = { onPointerEnter: () => setHighlight(item.id), onPointerLeave: () => setHighlight(null), onFocus: () => setHighlight(item.id), onBlur: () => setHighlight(null) }
        return item.id === -1 ? <button key={item.id} type="button" onClick={() => setOthers(true)} {...hovering}>{inner}</button>
          : <Link key={item.id} href={`/courses/${item.id}`} {...hovering}>{inner}</Link>
      })}
    </div> : <p className={styles.empty}>Курстар бойынша оқу әрекеті жоқ.</p>}
    {others && <Modal open title="Басқа курстар" onClose={() => setOthers(false)}>
      <ul className={styles.courseList}>{courses.slice(4).map(item => <li key={item.id}><Link href={`/courses/${item.id}`}><span>{item.title}</span><b>{count(item.count)}</b></Link></li>)}</ul>
      {data.course_count > courses.length && <p><Link href="/courses">Қалған курстарды ашу</Link></p>}
    </Modal>}
  </>
}
