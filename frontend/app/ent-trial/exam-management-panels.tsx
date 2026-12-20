'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { Card, Button, Badge, ErrorState, Spinner, EmptyState, Select } from '@/components/ui'
import { fetcher, downloadApiFile } from '@/lib/api'
import { formatDate } from '@/lib/date'

type MonitorItem = { id: number; access_id: number; full_name: string; title: string; deadline_at: string | null; proctor_last_seen_at: string | null; proctor_violations: number; proctor_status: string; question_count: number | null; answered: number; connection: 'pending' | 'offline' | 'active' }
type ResultItem = { id: number; full_name: string; title: string; total_score: number; maximum: string | null; submitted_at: string }
type Summary = { items: ResultItem[]; subjects: { subject: string; label: string; average: number; count: number }[]; difficulty: { variant_id: number; subject: string; position: number; prompt: string; average_pct: number; count: number }[] }

export function ExamMonitor() {
  const { data, error } = useSWR<{ items: MonitorItem[]; server_now: string }>('/ent-trial/admin/monitor', fetcher, { refreshInterval: 10000 })
  if (error) return <ErrorState message="Сынақтарды жүктеу мүмкін болмады." />
  if (!data) return <Spinner />
  return <section className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2"><h2 className="text-lg font-bold">Белсенді сынақтар ({data.items.filter(row => row.connection !== 'pending').length})</h2><span className="text-xs text-muted">Жаңартылды: {formatDate(data.server_now)}</span></div>
    {!data.items.length ? <EmptyState title="Белсенді сынақтар жоқ" /> : data.items.map(row => {
      const seconds = row.deadline_at ? Math.max(0, Math.ceil((Date.parse(row.deadline_at) - Date.parse(data.server_now)) / 1000)) : null
      return <Card key={row.id} className="p-4 space-y-2">
        <div className="flex flex-wrap justify-between gap-2"><div><p className="font-bold">{row.full_name}</p><p className="text-sm text-muted">{row.title}</p></div><Badge tone={row.connection === 'active' ? 'success' : 'warning'}>{row.connection === 'pending' ? 'Басталмаған' : row.connection === 'offline' ? 'Байланыс үзілген' : 'Белсенді'}</Badge></div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm"><span>Қалған уақыт: {seconds === null ? '—' : Math.floor(seconds / 60) + ' мин ' + seconds % 60 + ' сек'}</span><span>Жауаптар: {row.answered}/{row.question_count ?? '—'}</span><span>Ескертулер: {row.proctor_violations}</span><span>Соңғы байланыс: {row.proctor_last_seen_at ? formatDate(row.proctor_last_seen_at) : '—'}</span></div>
        <Link className="text-sm font-medium text-primary" href={`/ent-trial/accesses/${row.access_id}/results`}>Рұқсат нәтижелері</Link>
      </Card>
    })}
  </section>
}

export function ExamResults({ variants }: { variants: { id: number; title: string }[] }) {
  const [variant, setVariant] = useState('')
  const [exportError, setExportError] = useState('')
  const query = variant ? '?variant_id=' + variant : ''
  const { data, error } = useSWR<Summary>('/ent-trial/admin/results-summary' + query, fetcher)
  const percentages = (data?.items ?? []).flatMap(row => Number(row.maximum) > 0 ? [100 * Number(row.total_score) / Number(row.maximum)] : [])
  const average = percentages.length ? (percentages.reduce((a,b) => a+b,0)/percentages.length).toFixed(1)+'%' : '—'
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Нәтижелер</h2><div className="flex flex-wrap gap-2"><Select aria-label="Нұсқа" value={variant} onChange={e => setVariant(e.target.value)}><option value="">Барлық нұсқалар</option>{variants.map(v => <option key={v.id} value={v.id}>{v.title}</option>)}</Select><Button variant="secondary" disabled={!data?.items.length} onClick={async () => {try {setExportError(''); await downloadApiFile('/ent-trial/admin/results-export'+query,'unt-results.xlsx')} catch(e){setExportError((e as Error).message)}}}>Excel жүктеу</Button></div></div>
    {exportError && <ErrorState message={exportError} />}
    {error ? <ErrorState message="Нәтижелерді жүктеу мүмкін болмады." /> : !data ? <Spinner /> : <>
      <div className="grid gap-3 sm:grid-cols-3">{[['Аяқталған сынақтар',data.items.length],['Орташа нәтиже',average],['Ең жоғары нәтиже',percentages.length ? Math.max(...percentages).toFixed(1)+'%' : '—']].map(([label,value]) => <Card key={label} className="p-4"><p className="text-sm text-muted">{label}</p><strong className="text-2xl">{value}</strong></Card>)}</div>
      {!data.items.length ? <EmptyState title="Нәтижелер жоқ" /> : <>
        {data.subjects.length > 0 && <Card className="p-4 space-y-2"><h3 className="font-bold">Пәндер бойынша орташа ұпай</h3>{data.subjects.map(s => <div key={s.subject} className="flex justify-between gap-2 text-sm"><span>{s.label}</span><span>{s.average} балл ({s.count})</span></div>)}</Card>}
        {data.difficulty.length > 0 && <Card className="p-4 space-y-2"><h3 className="font-bold">Қиын сұрақтар</h3>{data.difficulty.map((q,i) => <div key={i} className="flex justify-between gap-3 border-b border-border py-2 text-sm"><span className="min-w-0 break-words">{q.position + 1}. {q.prompt}</span><span className="shrink-0">{q.average_pct}% ({q.count})</span></div>)}</Card>}
        <Card className="p-4 overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr><th className="p-2">Оқушы</th><th className="p-2">Нұсқа</th><th className="p-2">Ұпай</th><th className="p-2">Күні</th></tr></thead><tbody>{data.items.map(r => <tr key={r.id} className="border-t border-border"><td className="p-2"><Link className="text-primary font-medium" href={`/ent-trial/admin/attempts/${r.id}/result`}>{r.full_name}</Link></td><td className="p-2">{r.title}</td><td className="p-2 whitespace-nowrap">{r.total_score}/{r.maximum ?? '—'}</td><td className="p-2">{formatDate(r.submitted_at)}</td></tr>)}</tbody></table></Card>
      </>}
    </>}
  </section>
}
