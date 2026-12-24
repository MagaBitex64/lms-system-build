'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { api, ApiError } from '@/lib/api'
import { normalizeLeadPhone } from '@/lib/lead-validation'
import { audiences, formats, utmFields, type Audience, type ConsultationConfig, type LeadPath, type StudyFormat } from '@/lib/consultation'
import styles from './fenomen-consultation.module.css'

type Attempt = {id:string; path?:LeadPath}

function Flight(){
  return <svg className={styles.flight} viewBox="0 0 600 220" aria-hidden="true">
    <path className={styles.trail} d="M-8 161C102 89 194 244 284 141C334 78 209 69 240 139C264 188 368 133 423 83"/>
    <g className={styles.plane}><path fill="#ef9a13" d="M412 81 430 145 529 12Z"/><path fill="#ffe967" d="M353 60 529 12 412 81Z"/><path fill="#fff3a3" d="M412 81 529 12 438 94 430 145Z"/><path fill="#c87c05" d="M438 94 430 145 462 110Z"/><path fill="#ffcc19" d="M438 94 529 12 491 132Z"/></g>
  </svg>
}

function WhatsAppIcon(){
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a9.7 9.7 0 0 0-8.4 14.6L2.2 22l5.5-1.4A9.8 9.8 0 1 0 12 2Zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-3.2.9.9-3.1-.2-.3A8 8 0 1 1 12 19.7Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-1.9-1.2 7.1 7.1 0 0 1-1.3-1.7c-.1-.2 0-.4.1-.5l.4-.5.2-.4c.1-.2 0-.4 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.3.3-.8.8-.8 1.8 0 1.1.7 2.1.9 2.4.1.2 1.8 2.8 4.3 3.9.6.3 1.1.4 1.5.5.6.2 1.2.2 1.7.1.5-.1 1.4-.6 1.6-1.1.2-.6.2-1.1.1-1.2-.1-.2-.3-.2-.5-.3Z"/></svg>
}

export default function FenomenConsultation({config,dark,preview=false}:{config:ConsultationConfig;dark:boolean;preview?:boolean}){
  const [step,setStep]=useState(0)
  const [audience,setAudience]=useState<Audience>()
  const [format,setFormat]=useState<StudyFormat>()
  const [quick,setQuick]=useState(false)
  const [name,setName]=useState('')
  const [phone,setPhone]=useState('')
  const [consent,setConsent]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const heading=useRef<HTMLHeadingElement>(null)
  const nameInput=useRef<HTMLInputElement>(null)
  const phoneInput=useRef<HTMLInputElement>(null)
  const attempt=useRef<Attempt|null>(null)
  const sending=useRef(false)
  const interacted=useRef(false)
  const id=useId()
  const reduced=useReducedMotion()
  const parent=audience==='parent'&&!quick

  function track(event:string,path?:LeadPath){
    if(preview)return
    attempt.current??={id:crypto.randomUUID()}
    attempt.current.path??=path
    void api('/leads/events',{body:{attempt_id:attempt.current.id,event,path:attempt.current.path}}).catch(()=>{})
  }

  function go(next:number){interacted.current=true;setError('');setStep(next)}
  useEffect(()=>{if(interacted.current)heading.current?.focus({preventScroll:true})},[step])

  function chooseAudience(value:Audience){
    setQuick(false);setAudience(value)
    track('consultation_step_2','quiz')
    go(1)
  }
  function chooseFormat(value:StudyFormat){setFormat(value);track('consultation_step_3','quiz');go(2)}
  function startQuick(){
    setQuick(true);track('consultation_quick_start','quick');go(2)
  }

  async function submit(event:FormEvent){
    event.preventDefault()
    if(sending.current)return
    const normalized=normalizeLeadPhone(phone)
    if(!quick&&name.trim().length<2){setError('Аты-жөніңізді енгізіңіз.');nameInput.current?.focus();return}
    if(!normalized){setError('Нөмірді тексеріңіз. Үлгісі +7 (701) 123-45-67.');phoneInput.current?.focus();return}
    if(!consent){setError('Деректерді өңдеуге келісім беріңіз.');return}
    if(preview){setName('');setPhone('');go(3);return}
    sending.current=true;setBusy(true);setError('')
    const source=quick?'quick':'quiz'
    attempt.current??={id:crypto.randomUUID(),path:source}
    const params=new URLSearchParams(location.search)
    const utm=Object.fromEntries(utmFields.flatMap(key=>{const value=params.get(key);return value?[[key,value.slice(0,200)]]:[]}))
    try{
      await api<{id:number}>('/leads/consultation',{body:{attempt_id:attempt.current.id,started_path:attempt.current.path??source,source,
        name:quick?'':name,phone:normalized,audience:quick?null:audience,study_format:quick?null:format,consent,utm},signal:AbortSignal.timeout(12000)})
      setName('');setPhone('');go(3)
    }catch(err){
      setError(err instanceof ApiError&&[409,422,429].includes(err.status)
        ? err.status===429?'Тым көп сұрау жіберілді. Кейінірек қайталаңыз.':err.message
        :'Өтінім жіберілмеді. Байланысты тексеріп, қайта көріңіз.')
    }finally{sending.current=false;setBusy(false)}
  }

  const title=step===0?config.audience_question:step===1?(parent?config.parent_question:config.format_question):step===2?(quick?config.quick_question:config.contact_question):config.success_title
  const progress=Math.min(3,step+1)
  return <section id={preview?undefined:'contact'} aria-labelledby={id} data-theme={dark?'dark':'light'} className={styles.section}>
    {!preview&&<span id="courses" aria-hidden="true"/>}<div className={styles.container}><motion.div className={styles.panel} initial={reduced?false:{opacity:0,y:14}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:0.15}} transition={{duration:reduced?0:0.45}}>
      <div className={styles.intro}><span className={styles.eyebrow}>ТЕГІН КЕҢЕС</span>
        <h2 id={id}>{config.title[0]} <br/>{config.title[1]}<br/><em>{config.title[2]}</em></h2>
        <p>{parent?config.parent_description:config.description}</p><Flight/>
      </div>
      <article className={styles.formCard}>
        <div className={styles.top}><span>{step===3?'✓':quick&&step===2?'Тегін кеңес':`${progress} / 3`}</span>
          {step===0&&config.quick_enabled&&<button type="button" onClick={startQuick}>Бірден өтінім беру <ArrowUpRight size={14}/></button>}
          {step>0&&step<3&&<button type="button" disabled={busy} onClick={()=>go(quick?0:step-1)}><ArrowLeft size={14}/> Артқа</button>}
        </div>
        <div className={styles.track} role="progressbar" aria-label="Өтінім қадамы" aria-valuemin={0} aria-valuemax={3} aria-valuenow={progress}><div style={{width:`${progress*100/3}%`}}/></div>
        <div key={step} className={`${styles.step} ${step===3?styles.success:''}`}>
          {step===3&&<Check className={styles.check} aria-hidden="true"/>}<h3 ref={heading} tabIndex={-1}>{title}</h3>
          {step===0&&<div className={styles.choices}>{audiences.map(key=><button className={styles.choice} key={key} type="button" aria-pressed={audience===key} onClick={()=>chooseAudience(key)}>{config.audiences[key]}<ArrowRight size={19}/></button>)}</div>}
          {step===1&&<div className={styles.choices}>{formats.map(key=><button className={styles.choice} key={key} type="button" aria-pressed={format===key} onClick={()=>chooseFormat(key)}>{parent&&key==='undecided'?config.parent_undecided:config.formats[key]}<ArrowRight size={19}/></button>)}</div>}
          {step===2&&<form onSubmit={submit} noValidate>
            {!quick&&<label>{parent?'Атыңыз':'Атың'}<input ref={nameInput} autoComplete="name" value={name} maxLength={120} placeholder="Аты-жөні" onChange={e=>setName(e.target.value)}/></label>}
            <label>{parent?'Телефон нөміріңіз':'Телефон нөмірің'}<input ref={phoneInput} type="tel" inputMode="tel" autoComplete="tel" value={phone} maxLength={40} placeholder="+7 (___) ___-__-__" aria-describedby={error?`${id}-error`:undefined} onChange={e=>{setPhone(e.target.value);setError('')}}/></label>
            <label className={styles.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Кеңес алу үшін деректерімді өңдеуге келісемін.</label>
            {error&&<p id={`${id}-error`} role="alert" className={styles.error}>{error}</p>}
            <button type="submit" className={styles.primary} disabled={busy}>{busy?'Жіберілуде…':config.submit_label}<ArrowRight size={18}/></button>
            <p className={styles.hint}>{parent?'Кеңесшіміз сізге хабарласады.':'Кеңесшіміз саған хабарласады.'}</p>
          </form>}
          {step===3&&<><p>{config.success_message}</p><a href="#top" className={styles.primary} onClick={e=>{if(preview)e.preventDefault();attempt.current=null;setQuick(false);setAudience(undefined);setFormat(undefined);setConsent(false);go(0)}}>Басты бетке оралу</a></>}
        </div>
        {config.whatsapp&&<a className={styles.whatsapp} href={`https://wa.me/${config.whatsapp}?text=${encodeURIComponent(config.whatsapp_message)}`} target="_blank" rel="noopener noreferrer" onClick={e=>{if(preview)e.preventDefault();else track('consultation_whatsapp_click')}}><WhatsAppIcon/> WhatsApp-қа жазу</a>}
      </article>
    </motion.div></div>
  </section>
}
