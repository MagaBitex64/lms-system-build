'use client'
import {useState, useRef} from 'react'
import useSWR from 'swr'
import {useAuth} from '@/lib/auth'
import {api, fetcher} from '@/lib/api'
import {SUBJECT_NAMES} from '@/lib/ent'
import {CourseCover} from '../teacher/course-cover'
import {Button, Card, ErrorState, Field, Input, Select, Textarea} from './ui'

type CourseSettings = {id:number; title:string; description:string; announcement?:string; grade_level?:string|null; teacher_id?:number; teacher_name:string; ent_subject?:string|null; is_archived?:boolean; is_published:boolean}
export default function CourseWorkspaceSettings({course, isAdmin, reload, onSubject, onPublication}:{course:CourseSettings;isAdmin:boolean;reload:()=>Promise<unknown>;onSubject:()=>void;onPublication:()=>void}) {
  const {user}=useAuth()
  const [title,setTitle]=useState(course.title)
  const [description,setDescription]=useState(course.description)
  const [announcement,setAnnouncement]=useState(course.announcement??'')
  const [grade,setGrade]=useState(course.grade_level??'')
  const [teacher,setTeacher]=useState(String(course.teacher_id??''))
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const lock=useRef(false)
  const teachers=useSWR<Array<{id:number;full_name:string}>>(isAdmin?'/courses/available-teachers':null,fetcher)
  async function save(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(lock.current||!title.trim())return
    lock.current=true;setBusy(true);setError('');setMessage('')
    try {await api(`/courses/${course.id}/settings`,{method:'PATCH',body:{title:title.trim(),description,announcement,grade_level:grade||null,...(isAdmin&&teacher!==String(course.teacher_id??'')?{teacher_id:Number(teacher)}:{})}});await reload();setMessage('Өзгерістер сақталды.')}catch(err){setError((err as Error).message)}finally{lock.current=false;setBusy(false)}
  }
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <Card className="space-y-4"><h2 className="font-semibold">Курс параметрлері</h2><form className="space-y-4" onSubmit={save}>
      <Field label="Курс атауы"><Input required disabled={busy} maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></Field>
      <Field label="Сипаттама"><Textarea rows={3} disabled={busy} maxLength={5000} value={description} onChange={e=>setDescription(e.target.value)}/></Field>
      <Field label="Сынып / дайындық деңгейі"><Select disabled={busy} value={grade} onChange={e=>setGrade(e.target.value)}><option value="">Таңдалмаған</option>{Array.from({length:11},(_,i)=><option key={i+1} value={i+1}>{i+1}-сынып</option>)}<option value="ent">ҰБТ-ға дайындық</option></Select></Field>
      <Field label="Мұғалім">{isAdmin?<Select value={teacher} onChange={e=>setTeacher(e.target.value)} disabled={busy||!teachers.data}><option value={course.teacher_id}>{course.teacher_name}</option>{user?.role==='admin'&&user.id!==course.teacher_id&&<option value={user.id}>{user.full_name} (өзім)</option>}{teachers.data?.filter(x=>x.id!==course.teacher_id).map(x=><option key={x.id} value={x.id}>{x.full_name}</option>)}</Select>:<Input readOnly value={course.teacher_name}/>}</Field>
      {teachers.error&&<ErrorState message="Мұғалімдер тізімі жүктелмеді."/>}
      <Field label="Хабарландыру"><Textarea rows={3} disabled={busy} maxLength={5000} value={announcement} onChange={e=>setAnnouncement(e.target.value)}/></Field>
      {error&&<ErrorState message={error}/>}{message&&<p role="status" className="text-sm text-primary">{message}</p>}
      <Button type="submit" disabled={busy}>{busy?'Сақталуда…':'Сақтау'}</Button>
    </form></Card>
    <div className="space-y-4"><Card className="space-y-3"><h2 className="font-semibold">Пән және мұқаба</h2><div className="h-28 overflow-hidden rounded-xl"><CourseCover subject={course.ent_subject}/></div><p className="text-sm font-medium">{SUBJECT_NAMES[course.ent_subject??'']??course.ent_subject??'Пән белгіленбеген'}</p><p className="text-xs text-muted">Мұқаба курс пәніне сәйкес автоматты түрде таңдалады.</p>{isAdmin&&<Button variant="outline" onClick={onSubject}>Пәнді өзгерту</Button>}</Card>
    <Card className="space-y-3"><h2 className="font-semibold">Курс күйі</h2><p className="text-sm text-muted">{course.is_archived?'Мұрағатта':course.is_published?'Жарияланған':'Жоба'}</p><Button disabled={course.is_archived} variant="outline" onClick={onPublication}>{course.is_published?'Жариялаудан алып тастау':'Курсты жариялау'}</Button></Card></div>
  </div>
}
