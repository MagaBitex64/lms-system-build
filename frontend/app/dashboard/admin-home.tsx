'use client'

import Link from 'next/link'
import useSWR, { useSWRConfig, type SWRResponse } from 'swr'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, ChevronRight, ClipboardList, CreditCard, History, Plus, UserRoundPlus, UsersRound } from 'lucide-react'
import { api, fetcher } from '@/lib/api'
import { count, dateTime, dayLabel, leadHref, leadStatuses, overviewApi, periods, personHref, type Analytics, type LeadSummary, type Period } from '@/lib/admin-overview'
import { Avatar, Button, Field, Input, Modal, Select } from '@/components/ui'
import { StudentCreate } from '../admin/student-create'
import { ActivityChart, CourseChart, Sparkline } from './admin-charts'
import styles from './admin-home.module.css'

type Student = { id: number; full_name: string; course: string; created_at: string }
type AuditEvent = { id: number; summary: string; actor_name: string; created_at: string }

function Data<T>({ request, children }: { request: SWRResponse<T>; children: (value:T) => ReactNode }) {
  if (request.error) return <div className={styles.empty} role="alert">Деректерді жүктеу мүмкін болмады
    <button type="button" className={styles.link} onClick={() => request.mutate()}>Қайталап көру</button></div>
  if (!request.data) return <div className={styles.skeleton} role="status" aria-label="Жүктелуде…" />
  return children(request.data)
}

function Change({ value, previous }: { value: number; previous: number }) {
  const delta = value - previous
  const label = previous ? `${delta > 0 ? '+' : ''}${(100 * delta / previous).toLocaleString('kk-KZ', { maximumFractionDigits: 1 })}%`
    : delta ? '+' + count(delta) : 'Өзгеріс жоқ'
  const Icon = delta > 0 ? ArrowUpRight : delta < 0 ? ArrowDownRight : null
  return <span className={styles.change} data-direction={Math.sign(delta)} title="Алдыңғы кезеңмен салыстыру">{Icon && <Icon size={13} />}{label}</span>
}

const subjects = ['Математика', 'Физика', 'Биология', 'Химия', 'Қазақстан тарихы', 'Оқу сауаттылығы', 'Математикалық сауаттылық', 'Информатика']

function LeadCreate({ close, saved }: { close: () => void; saved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const running = useRef(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (running.current) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    running.current = true
    setBusy(true)
    setError('')
    try {
      await api('/admin/leads', { body: fields })
      saved()
      close()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Өтінімді сақтау мүмкін болмады.')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return <Modal open title="Өтінім қосу" onClose={close} closeDisabled={busy}>
    <form onSubmit={submit} className="space-y-4">
      <Field label="Аты-жөні"><Input name="name" minLength={2} maxLength={120} required /></Field>
      <Field label="Телефон нөмірі"><Input name="phone" type="tel" maxLength={40} required /></Field>
      <Field label="Пән"><Select name="course" required defaultValue=""><option value="" disabled>Пәнді таңдаңыз</option>{subjects.map(subject => <option key={subject}>{subject}</option>)}</Select></Field>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Сақталуда…' : 'Сақтау'}</Button>
    </form>
  </Modal>
}

export function AdminDashboardHome() {
  const [period, setPeriod] = useState<Period>('30')
  const [tab, setTab] = useState<'students'|'subscriptions'|'journal'>('students')
  const [action, setAction] = useState<'add'|'student'|'lead'|null>(null)
  const [notice, setNotice] = useState('')
  const { mutate } = useSWRConfig()
  const stats = useSWR<Analytics>(overviewApi + 'analytics?period=' + period, fetcher)
  const leads = useSWR<LeadSummary>(overviewApi + 'leads', fetcher, { refreshInterval: 30000 })
  const students = useSWR<Student[]>(overviewApi + 'students', fetcher)
  const journal = useSWR<AuditEvent[]>(tab === 'journal' ? overviewApi + 'journal' : null, fetcher)
  function refresh(message: string) {
    setNotice(message)
    void mutate(key => typeof key === 'string' && (key.startsWith(overviewApi) || key === 'admin-student-directory'))
  }

  const metrics = [
    { label: 'Барлық оқушылар', icon: UsersRound, value: stats.data?.students, href: '/admin' },
    { label: 'Белсенді оқушылар', icon: Activity, value: stats.data?.active, previous: stats.data?.previous_active, series: stats.data?.activity.map(row => row.current) },
    { label: 'Жаңа өтінімдер', icon: ClipboardList, value: stats.data?.leads, previous: stats.data?.previous_leads, series: stats.data?.lead_series },
    { label: 'Белсенді жазылымдар', icon: CreditCard, unavailable: true },
  ]

  return <div className={styles.overview}>
    <div className={styles.title}>
      <div><h1>Шолу</h1>{stats.data && !stats.error && <p className={styles.asOf} title={`${stats.data.start} — ${stats.data.end} · Asia/Almaty · Алдыңғы кезең: ${stats.data.previous_start} — ${stats.data.start}`}>Кезең шегі · {dayLabel(stats.data.end)} · Алматы</p>}</div>
      <div className={styles.tools}><label><CalendarDays size={16} /><select aria-label="Кезең" value={period} onChange={event => setPeriod(event.target.value as Period)}>
        {Object.entries(periods).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label><button type="button" className={styles.add} onClick={() => setAction('add')}><Plus size={17} />Қосу</button></div>
    </div>
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    <section className={styles.stats} aria-label="Негізгі көрсеткіштер">
      {metrics.map(({ label, icon: Icon, value, previous, series, href, unavailable }) => <div key={label} className={`${styles.card} ${styles.metric}`}>
        <div className={styles.metricLabel}><Icon size={17} />{href ? <Link href={href}>{label}</Link> : label}</div>
        {unavailable ? <p className={styles.muted}>Дерек жеткіліксіз</p> : <Data request={stats}>{() => <>
          <strong>{count(value ?? 0)}</strong>
          {previous === undefined ? <small className={styles.muted}>Қазір</small> : <Change value={value ?? 0} previous={previous} />}
          {series && <Sparkline values={series} />}
        </>}</Data>}
      </div>)}
    </section>
    <div className={styles.grid}>
      <section className={styles.card}>
        {!stats.data || stats.error ? <><h2>Оқушылар белсенділігі</h2><Data request={stats}>{() => null}</Data></>
          : <ActivityChart key={period} rows={stats.data.activity} />}
      </section>
      <section className={styles.card}>
        {!stats.data || stats.error ? <><h2>Курстар бойынша</h2><Data request={stats}>{() => null}</Data></>
          : <CourseChart key={period} data={stats.data} />}
      </section>
    </div>
    <div className={styles.grid}>
      <section className={styles.card}>
        <div className={styles.row}><h2>Соңғы өтінімдер</h2><Link className={styles.link} href="/admin/landing?tab=leads">Барлығы <ArrowRight size={15} /></Link></div>
        <div className={styles.records}><Data request={leads}>{value => value.recent.length ? value.recent.map(lead => <Link key={lead.id} href={leadHref(lead.id)} className={styles.record}>
          <Avatar name={lead.name || 'Өтінім'} size="sm" /><div className={styles.recordMain}><b>{lead.name || 'Өтінім №' + lead.id}</b>
            <small>{lead.audience_label || lead.course || '—'}</small></div><span className={styles.format}>{lead.format_label || '—'}</span>
          <span className={styles.pill} data-status={lead.status}>{leadStatuses[lead.status]}</span><time dateTime={lead.created_at}>{dateTime(lead.created_at)}</time>
        </Link>) : <p className={styles.empty}>Әзірге өтінімдер жоқ</p>}</Data></div>
      </section>
      <section className={styles.card} aria-label="Соңғы өзгерістер">
        <div className={styles.tabs}>{([['students','Оқушылар'],['subscriptions','Жазылымдар'],['journal','Журнал']] as const).map(([key, label]) =>
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
        <div className={styles.records} key={tab}>
          {tab === 'students' && <Data request={students}>{rows => rows.length ? rows.map(student => <Link key={student.id} href={personHref('student', student.id)} className={styles.record}>
            <Avatar name={student.full_name} size="sm" /><div className={styles.recordMain}><b>{student.full_name}</b><small>{student.course || 'Курс тағайындалмаған'}</small></div>
            <time dateTime={student.created_at}>{dateTime(student.created_at)}</time><ChevronRight size={14} />
          </Link>) : <p className={styles.empty}>Әзірге оқушылар жоқ.</p>}</Data>}
          {tab === 'subscriptions' && <p className={styles.empty}>Дерек жеткіліксіз. Жазылым мерзімі платформада тіркелмейді.</p>}
          {tab === 'journal' && <Data request={journal}>{rows => rows.length ? rows.map(row => <Link key={row.id} href="/admin/audit-logs" className={styles.record}>
            <History size={16} /><div className={styles.recordMain}><b>{row.summary}</b><small>{row.actor_name}</small></div><time dateTime={row.created_at}>{dateTime(row.created_at)}</time>
          </Link>) : <p className={styles.empty}>Әзірге әрекеттер жоқ.</p>}</Data>}
        </div>
      </section>
    </div>
    {action === 'add' && <Modal open title="Қосу" onClose={() => setAction(null)}>
      <div className={styles.addMenu}>
        <button type="button" onClick={() => setAction('student')}><UserRoundPlus size={18} />Оқушы қосу</button>
        <button type="button" onClick={() => setAction('lead')}><ClipboardList size={18} />Өтінім қосу</button>
        <Link href="/teacher/courses/new" onClick={() => setAction(null)}><BookOpen size={18} />Курс қосу</Link>
      </div>
    </Modal>}
    {action === 'student' && <StudentCreate close={() => setAction(null)} created={() => refresh('Оқушы қосылды.')} />}
    {action === 'lead' && <LeadCreate close={() => setAction(null)} saved={() => refresh('Өтінім қосылды.')} />}
  </div>
}
