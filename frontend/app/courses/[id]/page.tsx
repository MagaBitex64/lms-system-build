'use client'

import { useState, useRef, useEffect, type FormEvent, type ReactNode } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import useSWR, { useSWRConfig } from 'swr'
import {
  Archive,
  Pencil,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  ListChecks,
  Lock,
  Megaphone,
  MoreVertical,
  PlusCircle,
  Settings2,
  Trash,
  UserRound,
  Users,
} from 'lucide-react'
import { useI18n, type TKey } from '@/lib/i18n'
import { useAuth } from '@/lib/auth'
import { api, fetcher } from '@/lib/api'
import { SUBJECT_NAMES } from '@/lib/ent'
import { CourseCover } from '../../teacher/course-cover'
import CourseWorkspaceSettings from '@/components/course-workspace-settings'
import { CourseGradebook } from '@/components/course-gradebook'
import CourseEntVariants from '@/components/course-ent-variants'
import CourseContentSections from '@/components/course-content-sections'
import ContentAccessModal, {type AccessTarget} from '@/components/content-access-modal'
import {CourseEnrollmentManagement} from '@/components/enrollment-management'
import type {CourseSection} from '@/lib/course-sections'
import {
  Badge,
  Button,
  Card,
  DeletionConfirmModal,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Select,
  Spinner,
  Textarea,
} from '@/components/ui'
import styles from '@/components/course-detail.module.css'

type ItemType = 'lesson' | 'quiz' | 'homework'

type Item = {
  id: number
  type: ItemType
  title: string
  position: number
  section_id?: number | null
  is_visible: boolean
  sequential_unlock: boolean
  note?: string
  locked?: boolean
  completed?: boolean
  score?: number | null
  max_score?: number | null
  weight_pct?: number
  open_at?: string | null
  deadline_at?: string | null
  close_at?: string | null
  time_limit_minutes?: number | null
  topic_open?: boolean
  access_configured?: boolean
  access_group_ids?: number[]
  access_student_ids?: number[]
  quiz_access_rules?: Array<{target_type:string;target_id:number;max_attempts:number;deadline_at:string|null}>
}

type CourseGroup = {
  id: number
  code: string
  title: string
  direction: string
  stream: string
  capacity: number
  student_count: number
}

type CourseStudent = {
  id: number
  full_name: string
  email: string
  groups: Array<{ id: number; code: string }>
  direct_enrollment?: boolean | null
  legacy_access?: boolean
}

type Course = {
  id: number
  title: string
  description: string
  announcement?: string
  grade_level?: string | null
  teacher_name: string
  teacher_id?: number
  is_published: boolean
  is_archived?: boolean
  is_owner?: boolean
  enrollment_status?: string | null
  items: Item[] | null
  sections?: CourseSection[]
  groups?: CourseGroup[] | null
  students?: CourseStudent[] | null
  ent_subject?: string | null
}

const TYPE_ICON: Record<ItemType, ReactNode> = {
  lesson: <FileText size={18} />,
  quiz: <ListChecks size={18} />,
  homework: <BookOpen size={18} />,
}

function fmtDate(value?: string | null) {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString()
}

export default function CoursePage() {
  const { t } = useI18n()
  const { user } = useAuth()
  const router = useRouter()
  const params = useParams()
  const id = params.id as string
  const { data: course, error, isLoading, mutate } = useSWR<Course>(id ? `/courses/${id}` : null, fetcher)

  const { mutate: refreshCache } = useSWRConfig()
  const [publicationOpen, setPublicationOpen] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const publicationBusy = useRef(false)
  const [publicationError, setPublicationError] = useState<string | null>(null)
  const [publicationSuccess, setPublicationSuccess] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [itemType, setItemType] = useState<ItemType>('lesson')
  const [itemTitle, setItemTitle] = useState('')
  const [itemNote, setItemNote] = useState('')
  const [itemVisible, setItemVisible] = useState(true)
  const [itemSequential, setItemSequential] = useState(false)
  const [itemSectionId, setItemSectionId] = useState<number | null>(null)
  const [working, setWorking] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [accessTarget, setAccessTarget] = useState<AccessTarget | null>(null)
  const [activeTab, setActiveTab] = useState('course-content')
  const [materialQuery,setMaterialQuery] = useState('')
  const [sectionRequest,setSectionRequest] = useState(0)
  const [addMenu,setAddMenu] = useState(false)
  const [preview,setPreview] = useState(false)
  const [previewStudent,setPreviewStudent] = useState('')
  const [archiveOpen,setArchiveOpen] = useState(false)
  const [archiveBusy,setArchiveBusy] = useState(false)
  const previewResult = useSWR<Course>(preview && previewStudent && course?.is_owner ? `/courses/${id}/student-preview/${previewStudent}` : null, fetcher)
  useEffect(() => {
    const readHash=()=>{const hash=window.location.hash.slice(1);setActiveTab(['course-content','course-enrollments','course-ent','course-gradebook','course-settings'].includes(hash)?hash:'course-content')}
    readHash();window.addEventListener('hashchange',readHash);return()=>window.removeEventListener('hashchange',readHash)
  },[id])
  function chooseTab(tab:string) {setActiveTab(tab);window.history.pushState(null,'',`#${tab}`)}
  const [subjectSettingsOpen, setSubjectSettingsOpen] = useState(false)
  const [subjectConfirmed, setSubjectConfirmed] = useState(false)
  const [entSubjectDraft, setEntSubjectDraft] = useState('')
  const [savingEntSubject, setSavingEntSubject] = useState(false)
  const [entSubjectError, setEntSubjectError] = useState<string | null>(null)
  
  // Delete course states
  const [menuOpen, setMenuOpen] = useState(false)
  const [itemMenuId, setItemMenuId] = useState<number | null>(null)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  if (isLoading) return <Spinner className="mt-20" />
  if (error || !course) return <ErrorState message={t('errorOccurred')} />

  const items = (preview ? previewResult.data?.items : course.items) ?? []
  const completed = items.filter((i) => i.completed).length
  const isOwner = !!course.is_owner && !preview
  const courseId = course.id
  const currentEntSubject = course.ent_subject || ''
  async function togglePublication() {
    if (!course || !isOwner || publicationBusy.current) return
    publicationBusy.current = true
    setPublishing(true)
    setPublicationError(null)
    setPublicationSuccess(null)
    try {
      const updated = await api<Course>(`/courses/${course.id}`, {
        method: 'PUT',
        body: {
          title: course.title,
          description: course.description,
          announcement: course.announcement ?? '',
          is_published: !course.is_published,
        },
      })
      await mutate({ ...course, is_published: updated.is_published }, { revalidate: false })
      setPublicationOpen(false)
      setPublicationSuccess(updated.is_published ? 'Курс жарияланды.' : 'Курс жариялаудан алынды.')
      // Refresh catalog, dashboard and course caches without repeating the mutation.
      void refreshCache(key => typeof key === 'string' &&
        (key.startsWith('/courses') || key.startsWith('/dashboard') || key.startsWith('/teacher'))
      ).catch(() => {})
    } catch (err) {
      setPublicationError((err as Error).message || 'Курс күйін өзгерту мүмкін болмады. Қайта көріңіз.')
    } finally {
      publicationBusy.current = false
      setPublishing(false)
    }
  }

  async function saveEntSubject() {
    const subject = entSubjectDraft || currentEntSubject
    if (!subject) return
    setSavingEntSubject(true)
    setEntSubjectError(null)
    try {
      await api(`/courses/${courseId}/ent-subject`, { method: 'PUT', body: { subject, confirm_subject_change: subjectConfirmed } })
      await mutate()
      setSubjectSettingsOpen(false)
    } catch (err) {
      setEntSubjectError((err as Error).message || t('errorOccurred'))
    } finally {
      setSavingEntSubject(false)
    }
  }

  async function createItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (working || !itemTitle.trim()) return
    setWorking(true)
    setActionError(null)
    try {
      await api(`/courses/${id}/items`, {
        body: {
          type: itemType,
          title: itemTitle,
          note: itemNote,
          is_visible: itemVisible,
          sequential_unlock: itemSequential,
          section_id: itemSectionId,
        },
      })
      setItemTitle('')
      setItemNote('')
      setItemType('lesson')
      setItemVisible(true)
      setItemSequential(false)
      setAddOpen(false)
      await mutate()
    } catch (err) {
      setActionError((err as Error).message || t('errorOccurred'))
    } finally {
      setWorking(false)
    }
  }

  async function patchItem(itemId: number, body: Record<string, unknown>) {
    setActionError(null)
    try {
      await api(`/courses/items/${itemId}`, { method: 'PATCH', body })
      await mutate()
    } catch (err) {
      setActionError((err as Error).message || t('errorOccurred'))
    }
  }

  function openAddItem(sectionId: number | null = null, type: ItemType = 'lesson') {
    setItemType(type);setItemTitle('');setItemNote('');setItemVisible(true);setItemSequential(false)
    setItemSectionId(sectionId)
    setActionError(null)
    setAddOpen(true)
  }

  async function copyMaterial(item: Item) {
    if (working) return
    setWorking(true);setActionError(null)
    try {await api(`/courses/items/${item.id}/duplicate`,{method:'POST'});await mutate()} catch(err){setActionError((err as Error).message)} finally{setWorking(false)}
  }
  async function archiveCourse() {
    if(archiveBusy)return
    setArchiveBusy(true);setActionError(null)
    try {await api(`/courses/${courseId}/archive`,{method:'PATCH',body:{archived:!course?.is_archived}});await mutate();setArchiveOpen(false);void refreshCache(key=>typeof key==='string'&&(key.startsWith('/courses')||key.startsWith('/teacher')||key.startsWith('/dashboard')))}catch(err){setActionError((err as Error).message)}finally{setArchiveBusy(false)}
  }
  function openAccessModal(item: Item) { setAccessTarget({...item, kind:'item'}) }

  async function deleteCourse() {
    setIsDeleting(true)
    try {
      await api(`/courses/${id}`, { method: 'DELETE' })
      // Close modal and show success message
      setDeleteModalOpen(false)
      // Redirect to teacher courses page
      router.push('/teacher')
    } catch (err) {
      const msg = (err as Error).message
      if (msg.includes('404') || msg.includes('not found')) {
        setActionError(t('courseNotFound'))
      } else if (msg.includes('403') || msg.includes('permission')) {
        setActionError(t('noPermission'))
      } else if (msg.includes('5')) {
        setActionError(t('serverError'))
      } else {
        setActionError(t('courseDeleteError'))
      }
      setIsDeleting(false)
    }
  }

  const studentCount = (course?.students ?? []).length
  const shouldShowWarning = course?.is_published && studentCount > 0

  return (
    <div className={styles.page}>
      <nav className={styles.breadcrumb} aria-label="Курсқа өту жолы">
        <Link href="/courses" className="inline-flex items-center gap-1"><ArrowLeft size={15} />{t('catalog')}</Link>
        <ChevronRight size={15} aria-hidden="true" /><span aria-current="page">Курс</span>
      </nav>

      <header className={styles.hero}>
        <div className={styles.heroCover}><CourseCover subject={course.ent_subject}/></div>
        <div className={styles.heroMain}>
          <div className={styles.heroTop}>
            <div className={styles.heroCopy}>
              <div className="flex flex-wrap gap-2">
                <Badge tone={course.is_published ? 'success' : 'neutral'}>{course.is_archived ? 'Мұрағатта' : course.is_published ? t('published') : t('draft')}</Badge>
                {course.enrollment_status && <Badge tone={course.enrollment_status === 'approved' ? 'success' : 'warning'}>{t(course.enrollment_status as TKey)}</Badge>}
              </div>
              <h1 className={styles.heroTitle}>{course.title}</h1>
              {course.ent_subject && <p className="text-xs font-medium text-primary">{SUBJECT_NAMES[course.ent_subject]??course.ent_subject}</p>}
              {course.grade_level && <p className="text-sm text-muted">{course.grade_level === 'ent' ? 'ҰБТ-ға дайындық' : `${course.grade_level}-сынып`}</p>}
              {course.description && <p className={styles.heroDescription}>{course.description}</p>}
            </div>
            {isOwner && <div className={styles.heroActions}>
              <div className={styles.menuAnchor}>
                <button type="button" className={styles.menuTrigger} aria-label={t('courseOptions')} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><MoreVertical size={18} /></button>
                <DropdownMenu open={menuOpen} onClose={() => setMenuOpen(false)} items={[{label: 'Оқушы ретінде көру', icon:<Eye size={16}/>,onClick:()=>{setPreview(true);setPreviewStudent('');setSectionRequest(0);chooseTab('course-content')}},{label:course.is_archived?'Мұрағаттан шығару':'Мұрағаттау',icon:<Archive size={16}/>,onClick:()=>{setActionError(null);setArchiveOpen(true)}},{label:t('deleteCourse'),icon:<Trash size={16}/>,destructive:true,onClick:()=>setDeleteModalOpen(true)}]} />
              </div>
              <Button variant="outline" size="sm" onClick={()=>chooseTab('course-settings')}><Pencil size={15}/>Курсты өңдеу</Button>
              <Button size="sm" disabled={course.is_archived} onClick={()=>{setPublicationError(null);setPublicationOpen(true)}}>{course.is_published?'Жариялаудан алу':'Жариялау'}</Button>
            </div>}
            {preview&&<Button variant="outline" onClick={()=>{setPreview(false);setPreviewStudent('')}}>Өңдеуге қайту</Button>}
          </div>
          <div className={styles.heroMeta}>
            <div className={styles.metaItem}><span className={styles.metaIcon}><UserRound size={18} /></span><span className={styles.metaText}><small>{t('instructor')}</small><strong>{course.teacher_name}</strong></span></div>
            <div className={styles.metaItem}><span className={styles.metaIcon}><BookOpen size={18} /></span><span className={styles.metaText}><small>{t('lessons')}</small><strong>{items.length} {t('itemsCount')}</strong>{!isOwner && <em>{completed} / {items.length} {t('completed')}</em>}</span></div>
            {isOwner && <><div className={styles.metaItem}><span className={styles.metaIcon}><Users size={18}/></span><span className={styles.metaText}><small>Оқушылар</small><strong>{studentCount}</strong></span></div><div className={styles.metaItem}><span className={styles.metaText}><small>Топтар</small><strong>{course.groups?.length??0}</strong></span></div></>}
          </div>
        </div>
      </header>

      {publicationSuccess && <p role="status" className="rounded-lg border border-primary/20 bg-primary-soft p-3 text-sm text-primary">{publicationSuccess}</p>}
      <Modal open={publicationOpen} onClose={() => { if (!publicationBusy.current) setPublicationOpen(false) }} closeDisabled={publishing} title={course.is_published ? 'Курсты жариялаудан алып тастау' : 'Курсты жариялау'}>
        <p className="text-sm leading-relaxed text-muted">{course.is_published
          ? 'Курс жарияланған курстар каталогынан алынады. Оқу материалдары, топтар, тіркелімдер мен нәтижелер сақталады. Қолданыстағы ереже бойынша оқушылар курс материалдарын қайта жарияланғанға дейін аша алмайды.'
          : 'Курс жарияланған күйге өтіп, курстар каталогында көрсетіледі. Оқушылар автоматты түрде тіркелмейді.'}</p>
        {publicationError && <p role="alert" className="mt-3 text-sm text-red-700">{publicationError}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={publishing} onClick={() => setPublicationOpen(false)}>Бас тарту</Button>
          <Button disabled={publishing} onClick={() => void togglePublication()}>{publishing ? 'Сақталуда…' : course.is_published ? 'Жариялаудан алып тастау' : 'Жариялау'}</Button>
        </div>
      </Modal>
      {actionError && <ErrorState message={actionError} />}

      {course.announcement && (
        <Card className="flex gap-3 border-primary/20 bg-primary-soft/50">
          <Megaphone size={20} className="mt-0.5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-semibold text-foreground">{t('announcement')}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">{course.announcement}</p>
          </div>
        </Card>
      )}

      {preview&&<Card className="space-y-3"><h2 className="font-semibold">Оқушы көрінісі</h2><p className="text-sm text-muted">Тіркелген оқушының нақты қолжетімділігін тексеру. Бұл тек оқу көрінісі, тест бастау және жауап жіберу мүмкін емес.</p><Field label="Оқушы"><Select value={previewStudent} onChange={e=>setPreviewStudent(e.target.value)}><option value="">Оқушыны таңдаңыз</option>{course.students?.map(student=><option key={student.id} value={student.id}>{student.full_name}</option>)}</Select></Field>{previewResult.error&&<ErrorState message={previewResult.error.message}/>}</Card>}
      {isOwner&&<nav className={styles.sectionTabs} aria-label="Курс бөлімдері">{[['course-content','Курс мазмұны'],['course-enrollments','Оқушылар мен топтар'],['course-ent','Пәндік сынақ ҰБТ'],['course-gradebook','Бағалау журналы'],['course-settings','Параметрлер']].map(([key,label])=><a key={key} href={`#${key}`} aria-current={activeTab===key?'page':undefined} onClick={e=>{e.preventDefault();chooseTab(key)}}>{label}</a>)}</nav>}
      <section id="course-content" className={styles.sectionCard} hidden={isOwner&&activeTab!=='course-content'}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeading}><span className={styles.sectionIcon}><ClipboardList size={20}/></span><span><h2>{t('courseContent')}</h2><p>{items.length} материал</p></span></div>
          {isOwner&&<div className="relative flex items-center gap-2"><Button size="sm" onClick={()=>setAddMenu(!addMenu)} aria-haspopup="menu" aria-expanded={addMenu}><PlusCircle size={15}/>Материал қосу</Button><DropdownMenu open={addMenu} onClose={()=>setAddMenu(false)} items={[{label:'Бөлім',onClick:()=>setSectionRequest(n=>n+1)},{label:'Сабақ / теория',onClick:()=>openAddItem(null,'lesson')},{label:'Тапсырма',onClick:()=>openAddItem(null,'homework')},{label:'Тараулық тест',onClick:()=>openAddItem(null,'quiz')}]} /></div>}
        </div>
        {isOwner&&items.length>0&&<Input className="mb-3 max-w-sm" aria-label="Материалдарды іздеу" placeholder="Материалдарды іздеу…" value={materialQuery} onChange={e=>setMaterialQuery(e.target.value)}/>}
        {preview && (!previewStudent || previewResult.isLoading || previewResult.error) ? <p className="text-sm text-muted">Оқушыны таңдаңыз.</p> : ((preview ? previewResult.data?.items===null : course.items === null) ? (
          <EmptyState
            icon={<Lock size={22} />}
            title={t('locked')}
            hint={t('lockedHint')}
          />
        ) : items.length || course.sections?.length || isOwner ? (
          <CourseContentSections key={`${courseId}-${preview?'preview':'normal'}`} courseId={courseId} sections={(preview?previewResult.data?.sections:course.sections) ?? []} items={items} isOwner={isOwner} reload={mutate} onAdd={openAddItem} query={isOwner?materialQuery:''} createSectionRequest={isOwner?sectionRequest:undefined} onDuplicate={copyMaterial} onAccess={section=>setAccessTarget({...section,kind:'section'})}
            renderItem={(item, moveActions) => {
              const locked = item.locked
              const deadline = fmtDate(item.deadline_at)
              const content = (
                <div className={`${styles.itemRow} ${locked && !isOwner ? styles.itemRowLocked : ''}`}>
                  <span className={styles.itemIcon}>{!locked || isOwner ? TYPE_ICON[item.type] : <Lock size={18} />}</span>
                  <div className={styles.itemMain}>
                    <div className={styles.itemTitle}>
                      <strong>{item.title}</strong>
                      <span className={styles.itemBadges}><Badge tone="neutral">{item.type==='quiz'?'Тараулық тест':t(item.type)}</Badge>
                      {item.completed && <Badge tone="success">{t('completed')}</Badge>}
                      {!isOwner && locked && <Badge tone="warning">{t('locked')}</Badge>}
                      {isOwner && <><Badge tone={item.is_visible ? 'success' : 'neutral'}>{item.is_visible ? t('visible') : t('hidden')}</Badge><Badge tone={item.sequential_unlock ? 'warning' : 'neutral'}>{item.sequential_unlock ? 'Кезекпен құлыпталады' : 'Кезек шектеуі жоқ'}</Badge></>}
                      </span>
                    </div>
                    {item.note && <p className={styles.itemNote}>{item.note}</p>}
                    {isOwner && <p className={styles.itemNote}>{t('topicAccess')}: {(item.access_group_ids?.length ?? 0) + (item.access_student_ids?.length ?? 0)}</p>}
                  </div>
                  <div className={styles.itemMetrics}>
                    {item.time_limit_minutes ? <span><CalendarClock size={14} />{item.time_limit_minutes} минут</span> : item.type === 'quiz' ? <span><CalendarClock size={14} />Уақыт шегі: —</span> : null}
                    {item.max_score != null && <span><Settings2 size={14} />{t('maxScore')}: {item.max_score}</span>}
                    {deadline && <span><CalendarClock size={14} />{t('deadline')}: {deadline}</span>}
                    {item.weight_pct ? <span><Settings2 size={14} />{t('weight')}: {item.weight_pct}%</span> : null}
                  </div>
                  {isOwner ? <div className={styles.itemActions}>
                    <Button asChild size="sm" variant="outline" className={styles.openButton}><Link href={`/items/${item.id}`}>{t('openItem')}</Link></Button>
                    <div className={styles.menuAnchor}>
                      <button type="button" className={styles.menuTrigger} aria-label={`«${item.title}» әрекеттері`} aria-haspopup="menu" aria-expanded={itemMenuId === item.id} onClick={() => setItemMenuId(itemMenuId === item.id ? null : item.id)}><MoreVertical size={17} /></button>
                      <DropdownMenu open={itemMenuId === item.id} onClose={() => setItemMenuId(null)} items={[
                        {label:item.is_visible ? t('hidden') : t('visible'),icon:item.is_visible ? <EyeOff size={15} /> : <Eye size={15} />,onClick:()=>{void patchItem(item.id,{is_visible:!item.is_visible})}},
                        {label:item.sequential_unlock ? t('open') : t('locked'),icon:<Lock size={15} />,onClick:()=>{void patchItem(item.id,{sequential_unlock:!item.sequential_unlock})}},
                        {label:t('topicAccess'),icon:<Users size={15} />,onClick:()=>openAccessModal(item)},
                        ...moveActions,
                      ]} />
                    </div>
                  </div> : !locked && !preview && <span className={styles.itemActions}><span className="text-sm font-semibold text-primary">{t('openItem')}</span><ArrowRight size={18} className="text-primary" /></span>}
                </div>
              )
              return (
                <div key={item.id}>
                  {locked || isOwner || preview ? (
                    <div title={locked ? (item.topic_open === false ? t('topicClosedHint') : t('lockedHint')) : undefined}>{content}</div>
                  ) : (
                    <Link href={`/items/${item.id}`} className="block">
                      {content}
                    </Link>
                  )}
                </div>
              )
            }} />
        ) : (
          <EmptyState
            icon={<BookOpen size={22} />}
            title={t('noData')}
            action={isOwner ? <Button onClick={() => openAddItem()}>{t('addItem')}</Button> : undefined}
          />
        ))}
      </section>

      {isOwner && <div hidden={activeTab!=='course-enrollments'}><CourseEnrollmentManagement key={`enrollments-${courseId}`} courseId={courseId} groups={course.groups ?? []} students={course.students ?? []} canManage={user?.role === 'admin'} /></div>}

      {isOwner && activeTab==='course-ent' && <section id="course-ent" className={styles.sectionCard}>
        <div className={`${styles.sectionHeading} mb-4`}><span className={styles.sectionIcon}><ClipboardList size={20}/></span><span><h2>Пәндік сынақ ҰБТ</h2><p>Курс пәні бойынша нұсқалар</p></span></div>
        <CourseEntVariants courseId={courseId} subject={course.ent_subject??null} onConfigure={user?.role==='admin'?()=>chooseTab('course-settings'):undefined}/>
      </section>}
      {isOwner&&activeTab==='course-gradebook'&&<CourseGradebook courseId={String(courseId)} embedded/>}
      {isOwner&&activeTab==='course-settings'&&<CourseWorkspaceSettings key={courseId} course={course} isAdmin={user?.role==='admin'} reload={mutate} onSubject={()=>{setEntSubjectDraft(currentEntSubject);setSubjectConfirmed(false);setEntSubjectError(null);setSubjectSettingsOpen(true)}} onPublication={()=>{setPublicationError(null);setPublicationOpen(true)}}/>}
      <Modal open={archiveOpen} onClose={()=>{if(!archiveBusy)setArchiveOpen(false)}} closeDisabled={archiveBusy} title={course.is_archived?'Мұрағаттан шығару':'Курсты мұрағаттау'}><p className="text-sm text-muted">{course.is_archived?'Курс жоба ретінде қалпына келтіріледі.':'Курс жариялаудан алынады. Материалдар, тіркелімдер мен нәтижелер сақталады. Сынақ ҰБТ-ның жеке рұқсаттары өзгермейді.'}</p>{actionError&&<ErrorState message={actionError}/>}<div className="mt-4 flex justify-end gap-2"><Button variant="outline" disabled={archiveBusy} onClick={()=>setArchiveOpen(false)}>Бас тарту</Button><Button disabled={archiveBusy} onClick={()=>void archiveCourse()}>{archiveBusy?'Сақталуда…':'Растау'}</Button></div></Modal>

        {user?.role === 'admin' && <Modal open={subjectSettingsOpen} onClose={() => setSubjectSettingsOpen(false)} title="Курс параметрлері">
          <Card className="space-y-3 border-primary/20 bg-primary-soft/30">
            <div>
              <p className="text-sm font-semibold text-foreground">Курс пәні</p>
              <p className="mt-1 text-sm text-muted">
                Пәндік сынақ нұсқаларын құру үшін курсқа ҰБТ пәнін бекітіңіз.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field label="Пәнді таңдаңыз">
                  <Select
                    value={entSubjectDraft || currentEntSubject}
                    onChange={(event) => {setEntSubjectDraft(event.target.value); setSubjectConfirmed(false)}}
                  >
                    <option value="">Пәнді таңдаңыз</option>
                    {Object.entries(SUBJECT_NAMES).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button
                type="button"
                onClick={saveEntSubject}
                disabled={savingEntSubject || !(entSubjectDraft || currentEntSubject) || (!!currentEntSubject && entSubjectDraft !== currentEntSubject && !subjectConfirmed)}
              >
                {savingEntSubject ? t('loading') : 'Пәнді сақтау'}
              </Button>
            </div>
            <p className="text-sm text-muted">Өзгеріс тек жаңа нұсқаларға қолданылады. Бұрынғы нұсқалар, сұрақтар мен нәтижелер өзгермейді.</p>
            {currentEntSubject && entSubjectDraft && entSubjectDraft !== currentEntSubject && <label className="flex gap-2 text-sm"><input type="checkbox" checked={subjectConfirmed} onChange={e => setSubjectConfirmed(e.target.checked)} />Курс пәнін өзгертуді растаймын. Бұрынғы нұсқалардың пәні сақталады.</label>}
            {entSubjectError && <ErrorState message={entSubjectError} />}
          </Card>
        </Modal>}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Материал қосу">
        <form onSubmit={createItem} className="space-y-4">
          <Field label="Бөлім"><Select value={itemSectionId ?? ''} onChange={event => setItemSectionId(event.target.value ? Number(event.target.value) : null)}>
            <option value="">Бөлімге бөлінбеген материалдар</option>
            {(course.sections ?? []).map(section => <option key={section.id} value={section.id}>{section.title}</option>)}
          </Select></Field>
          <Field label={t('title')}>
            <Input value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} required />
          </Field>
          <Field label={t('content')}>
            <Select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType)}>
              <option value="lesson">Сабақ / теория</option>
              <option value="quiz">Тараулық тест</option>
              <option value="homework">{t('homework')}</option>
            </Select>
          </Field>
          <Field label={t('note')}>
            <Textarea value={itemNote} onChange={(e) => setItemNote(e.target.value)} rows={3} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted p-3 text-sm">
              <input type="checkbox" checked={itemVisible} onChange={(e) => setItemVisible(e.target.checked)} />
              {t('visible')}
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted p-3 text-sm">
              <input type="checkbox" checked={itemSequential} onChange={(e) => setItemSequential(e.target.checked)} />
              {t('locked')}
            </label>
          </div>
          {actionError && <ErrorState message={actionError} />}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={working}>
              {working ? t('loading') : t('create')}
            </Button>
          </div>
        </form>
      </Modal>

      {accessTarget && <ContentAccessModal key={`${accessTarget.kind}-${accessTarget.id}`} courseId={courseId} target={accessTarget} students={course.students ?? []} groups={course.groups ?? []} parent={accessTarget.kind==='item' ? (course.sections ?? []).find(s=>s.id===accessTarget.section_id) : undefined} onClose={()=>setAccessTarget(null)} onSaved={mutate} />}

      {/* Delete Course Modal */}
      <DeletionConfirmModal
        open={deleteModalOpen}
        onClose={() => !isDeleting && setDeleteModalOpen(false)}
        onConfirm={deleteCourse}
        title={t('confirmDeleteCourse')}
        description={t('deleteWarning')}
        courseName={course.title}
        warning={shouldShowWarning ? t('publishedWithStudents') : undefined}
        isLoading={isDeleting}
      />
    </div>
  )
}
