'use client'

import { Fragment, useState } from 'react'
import Image from 'next/image'
import { ChevronDown } from 'lucide-react'
import styles from './landing.module.css'
import Fenomen from './components/Fenomen'
import FenomenStory from './components/FenomenStory'
import FenomenSteps from './components/FenomenSteps'
import FenomenResults from './components/FenomenResults'
import FenomenTeachers from './components/FenomenTeachers'
import FenomenBranch from './components/FenomenBranch'
import FenomenConsultation from './components/FenomenConsultation'
import useSWR from 'swr'
import { fetcher } from '@/lib/api'
import type { LandingContent, SectionKey } from '@/lib/landing'

const whatsappUrl = 'https://api.whatsapp.com/send?phone=7474794383'
const mapUrl = 'https://2gis.kz/shymkent/geo/70000001026160761/69.614394,42.304299'

const faqs = [
  ['Алғашқы апта шынымен тегін бе?', 'Иә. Жеті күн ішінде сабаққа қатысып, оқу форматы мен мұғалімнің әдісін бағалай аласыз.'],
  ['Онлайн оқуға бола ма?', 'Әрине. Оқушы жеке кабинеті арқылы бейнесабақтарды көреді. Қаласаңыз, Шымкенттегі филиалға келіп оқуға да болады.'],
  ['Жеке кабинетке қалай кіремін?', 'Курсқа тіркелгеннен кейін әкімші сізге жеке кіру деректерін береді.'],
  ['Курстар қалай ашылады?', 'Төлем мен тіркелу расталған соң, әкімші таңдалған курсты, ал мұғалім қажетті сабақтарды ашады.'],
  ['Филиал қай жерде?', 'Шымкент қаласы, Төле би, 32А.'],
]

function Brand() {
  return <span className={styles.brand}><span className={styles.logo}><Image src="/logo.jpg" alt="Fenomen логотипі" width={46} height={46} /></span><span><b>FENOMEN</b><small>ҰБТ-ға дайындық мектебі</small></span></span>
}

function WhatsAppIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a9.7 9.7 0 0 0-8.4 14.6L2.2 22l5.5-1.4A9.8 9.8 0 1 0 12 2Zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-3.2.9.9-3.1-.2-.3A8 8 0 1 1 12 19.7Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-1.9-1.2 7.1 7.1 0 0 1-1.3-1.7c-.1-.2 0-.4.1-.5l.4-.5.2-.4c.1-.2 0-.4 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.4-.6 1.6-1.1.2-.6.2-1.1.1-1.2-.1-.2-.3-.2-.5-.3Z" /></svg>
}

function SectionHead({ eyebrow, title, text, light = false }: { eyebrow: string; title: string; text?: string; light?: boolean }) {
  return <div className={`${styles.sectionHead} ${light ? styles.light : ''}`}><span>{eyebrow}</span><h2>{title}</h2>{text && <p>{text}</p>}</div>
}

function FAQSection() {
  return <section className={styles.section}><SectionHead eyebrow="Сұрақ пен жауап" title="Жиі қойылатын сұрақтар" /><div className={styles.faq}>{faqs.map(([question, answer], index) => <details key={question} open={index === 0}><summary>{question}<ChevronDown /></summary><p>{answer}</p></details>)}</div></section>
}

function LandingFooter({hiddenSections=[]}:{hiddenSections?:string[]}) {
  return <footer className={styles.footer}><div className={styles.footerMain}><div className={styles.footerBrand}><Brand /><p>ҰБТ-ға дайындықты жоспарлы, түсінікті және нәтижелі ететін оқу ортасы.</p><a className={`${styles.whatsappButton} ${styles.footerWhatsapp}`} href={whatsappUrl} target="_blank" rel="noreferrer"><WhatsAppIcon /> WhatsApp-қа жазу</a></div><div><h3>Fenomen.kaz</h3><a href="#courses">Курстар</a>{!hiddenSections.includes('teachers')&&<a href="#teachers">Мұғалімдер</a>}{!hiddenSections.includes('results')&&<a href="#results">Нәтижелер</a>}</div><div><h3>Мекенжай</h3><a href={mapUrl} target="_blank" rel="noreferrer">Шымкент филиалы</a><span>Төле би, 32А</span></div><div><h3>Байланыс</h3><a href={whatsappUrl} target="_blank" rel="noreferrer">+7 747 794 38 83</a><a href="#contact">Instagram</a></div></div><div className={styles.footerBottom}>© 2026 Fenomen.kaz. Барлық құқықтар қорғалған.<a href="#top">Жоғарыға көтерілу ↑</a></div></footer>
}

export default function HomePage() {
  const [dark,setDark]=useState(false)
  const {data,error,mutate}=useSWR<LandingContent>('/public/landing',fetcher)
  const sections=data?.sections??(['hero','story','steps','results','teachers'] as SectionKey[]).map(key=>({key,published:true}))
  const hiddenSections:string[]=sections.filter(s=>!s.published).map(s=>s.key)
  if(data&&!data.branches?.length)hiddenSections.push('branch')
  const render=(key:SectionKey)=>{
    switch(key){
      case 'hero':return <Fenomen hiddenSections={hiddenSections} onThemeChange={setDark} config={data?.hero} stats={data?.stats}/>;
      case 'story':return <FenomenStory dark={dark}/>;
      case 'steps':return <FenomenSteps dark={dark}/>;
      case 'results':return <FenomenResults dark={dark}/>;
      case 'teachers':return data?<FenomenTeachers dark={dark} rows={data.teachers}/>:<section id="teachers" className="p-8">{error?<button onClick={()=>mutate()}>Қайта жүктеу</button>:'Мұғалімдер жүктелуде…'}</section>;
    }
  }
  return <main className={styles.landing}>{sections.some(s=>s.key==='hero'&&!s.published)&&<Fenomen hideHero hiddenSections={hiddenSections} onThemeChange={setDark}/>} {sections.map(({key,published})=>published?<Fragment key={key}>{render(key)}</Fragment>:null) }{data?.branches&&<FenomenBranch rows={data.branches} dark={dark}/>}{data?.consultation?.enabled?<FenomenConsultation config={data.consultation} dark={dark}/>:<span id="contact"><span id="courses"/></span>}<FAQSection/><LandingFooter hiddenSections={hiddenSections}/></main>
}
