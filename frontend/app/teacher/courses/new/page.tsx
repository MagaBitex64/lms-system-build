'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import useSWR from 'swr'
import { ArrowLeft, BookOpen, Eye, FileText, UserRound } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { useAuth, type User } from '@/lib/auth'
import { api, fetcher } from '@/lib/api'
import { Badge, Button, Card, Field, Input, Select, Textarea, PageHeader, ErrorState } from '../../../components/ui'
import { SUBJECT_NAMES } from '@/lib/ent'
import { CourseCover } from '../../course-cover'
import styles from '../../my-courses.module.css'

export default function NewCoursePage() {
  const { t } = useI18n()
  const { user } = useAuth()
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [entSubject, setEntSubject] = useState('')
  const [gradeLevel, setGradeLevel] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [published, setPublished] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const { data: teachers, error: teachersError } = useSWR<Pick<User, 'id' | 'full_name'>[]>(user?.role === 'admin' ? '/courses/available-teachers' : null, fetcher)
  const teacherName = teacherId ? teachers?.find(teacher => teacher.id === Number(teacherId))?.full_name : user?.full_name

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy.current || !user) return
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const isPublished = submitter?.value === 'publish'
    if (!title.trim()) { setError('Курс атауын енгізіңіз.'); return }
    busy.current = true
    setPublished(isPublished)
    setLoading(true)
    setError(null)
    try {
      const created = await api<{ id: number }>('/courses', {
        body: { title: title.trim(), description: description.trim(), is_published: isPublished, ent_subject: entSubject, grade_level: gradeLevel || null, ...(teacherId ? { teacher_id: Number(teacherId) } : {}) },
      })
      router.push(`/courses/${created.id}`)
    } catch (err) {
      setError((err as Error).message || t('errorOccurred'))
      busy.current = false
      setLoading(false)
      setPublished(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/teacher/courses"><ArrowLeft size={15} />{t('courseManagement')}</Link>
      </Button>
      <PageHeader title={t('newCourse')} description="Курс туралы негізгі ақпаратты толтырыңыз." />
      <form onSubmit={handleSubmit} className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
        <Card className="min-w-0 space-y-5 p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold"><FileText size={19} className="text-primary" />Негізгі ақпарат</h2>
          <Field label="Курс атауы *">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Мысалы, Информатика — 7-сынып" maxLength={200} required disabled={loading} />
          </Field>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field label="Пән *" hint="Пәндік сынақ ҰБТ осы пәнге байланады.">
              <Select value={entSubject} onChange={e => setEntSubject(e.target.value)} required disabled={loading}>
                <option value="">Пәнді таңдаңыз</option>
                {Object.entries(SUBJECT_NAMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Select>
            </Field>
            <Field label="Сынып / дайындық деңгейі">
              <Select value={gradeLevel} onChange={e => setGradeLevel(e.target.value)} disabled={loading}>
                <option value="">Таңдалмаған</option>
                {Array.from({length: 11}, (_, i) => String(i + 1)).map(level => <option key={level} value={level}>{level}-сынып</option>)}
                <option value="ent">ҰБТ-ға дайындық</option>
              </Select>
            </Field>
          </div>
          <Field label={t('description')}>
            <Textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} maxLength={5000} placeholder="Курстың мақсаты мен мазмұнын қысқаша сипаттаңыз" disabled={loading} />
          </Field>
          <Field label="Мұғалім *">
            {user?.role === 'admin' ? <Select value={teacherId} onChange={e => setTeacherId(e.target.value)} disabled={loading || !teachers}>
              <option value="">{user.full_name} (өзім)</option>
              {teachers?.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.full_name}</option>)}
            </Select> : <Input value={user?.full_name ?? ''} readOnly />}
          </Field>
          {teachersError && <ErrorState message="Мұғалімдер тізімі жүктелмеді." />}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted/50 p-3">
            <div><p className="text-sm font-medium">Курс күйі</p><p className="mt-1 text-xs text-muted">Курсты бірден жариялауға немесе жоба ретінде сақтауға болады.</p></div>
            <Badge tone={published ? 'success' : 'neutral'}>{published ? t('published') : t('draft')}</Badge>
          </div>
          {error && <ErrorState message={error} />}
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {loading ? <Button variant="outline" type="button" disabled>{t('cancel')}</Button> : <Button asChild variant="outline"><Link href="/teacher/courses">{t('cancel')}</Link></Button>}
            <Button variant="secondary" type="submit" value="draft" disabled={loading || !user}>{loading && !published ? t('loading') : 'Жоба ретінде сақтау'}</Button>
            <Button type="submit" value="publish" disabled={loading || !user}>{loading && published ? t('loading') : 'Курсты жариялау'}</Button>
          </div>
        </Card>
        <aside className="min-w-0 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-semibold"><Eye size={19} className="text-primary" />Курс көрінісі</h2>
          <Card className="min-w-0 p-3">
            <div className={styles.cover}><CourseCover subject={entSubject} /><div className={styles.status}><Badge tone={published ? 'success' : 'neutral'}>{published ? t('published') : t('draft')}</Badge></div></div>
            <div className="space-y-2 px-1 pb-1 pt-3">
              <p className="break-words text-xs font-medium text-primary">{SUBJECT_NAMES[entSubject] || 'Пән таңдалмаған'}{gradeLevel && ` · ${gradeLevel === 'ent' ? 'ҰБТ-ға дайындық' : `${gradeLevel}-сынып`}`}</p>
              <h3 className="break-words font-semibold">{title.trim() || 'Курс атауы'}</h3>
              <p className="line-clamp-3 break-words text-sm text-muted">{description.trim() || 'Курс сипаттамасы'}</p>
              <p className="flex items-center gap-2 break-words text-xs text-muted"><UserRound size={15} className="shrink-0" />{teacherName || 'Мұғалім'}</p>
              <p className="flex items-center gap-2 text-xs text-muted"><BookOpen size={15} />0 {t('itemsCount')}</p>
            </div>
          </Card>
          <p className="text-xs leading-relaxed text-muted">Мұқаба таңдалған пәнге сәйкес автоматты түрде қойылады.</p>
        </aside>
      </form>
    </div>
  )
}
