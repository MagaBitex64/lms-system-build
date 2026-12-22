'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import styles from './fenomen-steps.module.css'

const steps = [
  ['Өтінім қалдыру', 'Атың мен телефон нөміріңді қалдыр. Менеджер саған хабарласып, оқу бағдарламасын түсіндіреді.'],
  ['Деңгейді анықтау', 'Қысқа тест тапсыр. Қай тақырыптарды жақсы білетініңді, қайсысын қайталау керегін бірге анықтаймыз.'],
  ['Оқуды бастау', 'Жеке кабинетіңді аш. Мұнда таңдаған курсың, сабақтар мен тапсырмалар бір жерде тұрады.'],
  ['Жүйелі дайындалу', 'Бейнесабақты көр, есеп шығар. Түсінбеген жеріңді мұғалімнен сұра.'],
  ['Нәтижені бақылау', 'Әр аптада сынақ тестін тапсыр. Алдыңғы нәтижелеріңмен салыстырып, келесі аптада нені қайталайтыныңды шеш.'],
]

function StudyArt() {
  const id = useId()
  return <svg viewBox="0 0 320 340" aria-hidden="true">
    <defs><linearGradient id={id + 'sea'} x2="1" y2="1"><stop stopColor="#86efff" /><stop offset="1" stopColor="#008ace" /></linearGradient><linearGradient id={id + 'sun'}><stop stopColor="#ffed83" /><stop offset="1" stopColor="#ffc524" /></linearGradient></defs>
    <g stroke="#9eeaff" fill="none" opacity=".38" transform="rotate(-29 160 170)"><ellipse cx="160" cy="170" rx="194" ry="74" /><ellipse cx="160" cy="170" rx="219" ry="91" /><ellipse cx="160" cy="170" rx="244" ry="109" /></g>
    <g transform="translate(160 162) rotate(-9)">
      <path d="M-95 58L0 15 95 58V75L0 119 -95 76Z" fill="#0373af" /><path d="M-95 58L0 14 95 58 0 102Z" fill={`url(#${id}sea)`} stroke="#bcf6ff" />
      <path d="M-95 18L0 -25 95 18V35L0 79 -95 36Z" fill="#f08717" /><path d="M-95 18L0 -26 95 18 0 62Z" fill={`url(#${id}sun)`} />
      <path d="M-57 -43V-3Q0 46 57 -3V-43" fill="#009aca" /><path d="M0 -90L109 -43V-35L0 13 -109 -35V-43Z" fill="#006796" /><path d="M0 -92L109 -43 0 5 -109 -43Z" fill={`url(#${id}sea)`} stroke="#adf6ff" />
      <path d="M0 -44L81 -23V33" stroke="#ffe077" strokeWidth="5" fill="none" /><ellipse cy="-44" rx="11" ry="5" fill="#ffdc47" /><path d="M81 22L72 53H90Z" fill="#ffce24" /><circle cx="81" cy="23" r="6" fill="#fff1a3" />
    </g>
    <circle cx="240" cy="41" r="8" fill="#ffd02c" /><circle cx="49" cy="219" r="5" fill="#acf2ff" /><path fill="#fff" d="M68 58Q68 80 90 80Q68 80 68 102Q68 80 46 80Q68 80 68 58M261 225Q261 241 277 241Q261 241 261 257Q261 241 245 241Q261 241 261 225" />
  </svg>
}

function VideoLesson() {
  const [playing, setPlaying] = useState(false)
  const pattern = useId()
  return <div className={styles.box}>
    <div className={styles.between}><h3>Сызықтық теңдеулер</h3><small>02 / 03</small></div>
    <div className={styles.board}>
      <svg viewBox="0 0 440 150" role="img" aria-label={playing ? '3x = 19 − 4. x = 15 ÷ 3 = 5' : '3x + 4 = 19'}>
        <defs><pattern id={pattern} width="19" height="19" patternUnits="userSpaceOnUse"><path d="M19 0H0V19" stroke="#ffffff30" fill="none" /></pattern></defs>
        <rect width="440" height="150" fill={`url(#${pattern})`} />
        <g fill="white" fontSize="18"><text x="28" y="47">3x + 4 = 19</text>{playing && <><text x="28" y="85" fill="#ffe17d">3x = 19 − 4</text><text x="28" y="123">x = 15 ÷ 3 = 5</text></>}</g>
        <path d="M280 113H420M325 18V137" stroke="white" /><path d="M290 132L391 15" stroke="#ffd02c" strokeWidth="4" />
      </svg>
      <button type="button" className={styles.play} aria-label={playing ? 'Қайта бастау' : 'Мысалды көрсету'} aria-pressed={playing} onClick={() => setPlaying(value => !value)}>{playing ? '↻' : '▶'}</button>
    </div>
    <div className={styles.between}><b>Есептің шешімі</b><small>Бейнесабақ үлгісі</small></div>
  </div>
}

function ProgressScreen() {
  const gradient = useId()
  return <div className={styles.box}>
    <div className={styles.between}><h3>Менің нәтижелерім</h3><small>Сынақ тесті</small></div>
    <div className={styles.paper} style={{ marginTop: '2cqw' }}>
      <div className={styles.between}><b className={styles.score}>96 балл</b><span className={styles.pill}>+8 балл</span></div>
      <svg className={styles.chart} viewBox="0 0 510 167" role="img" aria-label="Төрт апталық нәтиженің шартты мысалы">
        <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor="#1cbbef" stopOpacity=".38" /><stop offset="1" stopColor="#1cbbef" stopOpacity="0" /></linearGradient></defs>
        <path d="M20 35H490M20 80H490M20 125H490" stroke="#cee1ee" strokeDasharray="4 5" />
        <path d="M25 119L175 82 325 75 475 22V136H25Z" fill={`url(#${gradient})`} />
        <path className={styles.trace} d="M25 119L175 82 325 75 475 22" fill="none" stroke="#00769b" strokeWidth="5" />
        {[119, 82, 75, 22].map((y, j) => <g key={j}><circle cx={25 + j * 150} cy={y} r="8" fill="#ffce29" stroke="#006a90" strokeWidth="3" /><text x={j * 146 + 5} y="161" fill="#425d71" fontSize="15">{j + 1}-апта</text></g>)}
      </svg>
    </div>
  </div>
}

export default function FenomenSteps({ dark }: { dark: boolean }) {
  const [active, setActive] = useState(0)
  const [answer, setAnswer] = useState<number | null>(null)
  const [indicator, setIndicator] = useState({ top: 0, height: 0 })
  const list = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    const element = list.current
    if (!element) return
    const update = () => {
      const selected = element.querySelector<HTMLElement>('[data-active="true"]')
      if (selected) setIndicator({ top: selected.offsetTop, height: selected.offsetHeight })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    const selected = element.querySelector<HTMLElement>('[data-active="true"]')
    if (selected) observer.observe(selected)
    return () => observer.disconnect()
  }, [active])

  function select(index: number, moveFocus = false) {
    setActive((index + steps.length) % steps.length)
    if (moveFocus) next.current?.focus({ preventScroll: true })
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const index = (active + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1) + steps.length) % steps.length
    setActive(index)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[index]?.focus({ preventScroll: true })
  }

  const action = <a href="#contact" className={styles.action}>7 күн тегін оқу <ArrowRight size={20} aria-hidden="true" /></a>
  return <section className={styles.section} data-theme={dark ? 'dark' : 'light'} aria-labelledby="process-title">
    <div className={styles.inner}>
      <h2 id="process-title">Fenomen-де <em>оқу</em> қалай өтеді?</h2>
      <div className={styles.grid}>
        <div>
          <div className={styles.list} ref={list} onKeyDown={keyboard}>
            <div className={styles.line} aria-hidden="true" style={{ height: indicator.height, transform: `translateY(${indicator.top}px)` }} />
            {steps.map(([title, description], index) => <div className={styles.step} key={title} data-active={active === index}>
              <button type="button" onClick={() => select(index)} aria-expanded={active === index} aria-controls={id + index}><span>0{index + 1}</span>{title}</button>
              <p id={id + index} hidden={active !== index}>{description}</p>
            </div>)}
          </div>
          <div className={styles.mobile}>
            <div className={styles.numbers} onKeyDown={keyboard}>{steps.map(([title], index) => <button type="button" aria-label={title} aria-pressed={active === index} key={title} onClick={() => select(index)}>0{index + 1}</button>)}</div>
            <div aria-live="polite" className={styles.mobileCopy}><h3>{steps[active][0]}</h3><p>{steps[active][1]}</p></div>
          </div>
          <div className={styles.desktopAction}>{action}</div>
        </div>
        <figure className={styles.stage}>
          <div className={styles.device}>
            <div className={styles.lid}>
              <div className={styles.screen}>
                <div className={styles.bar}><b className={styles.brand}><img src="/fenomen-hero/fenomen.jpg" alt="" />FENOMEN</b><span>Оқу платформасы · Үлгі</span></div>
                <div className={styles.display} key={active}>
                  {active === 0 && <div className={styles.login}>
                    <div className={styles.art}><StudyArt /></div>
                    <div className={styles.form}><h3>Оқуды бастайық!</h3><small>Атың</small><div className={styles.field}><b>Айдана</b></div><small>Телефон нөмірің</small><div className={styles.field}><b>+7 (7••) ••• •• ••</b></div><button type="button" className={styles.gold} onClick={() => select(1, true)}>Өтінім қалдыру →</button></div>
                  </div>}
                  {active === 1 && <div className={styles.box}>
                    <div className={styles.between}><h3>Деңгейіңді тексер</h3><small>Математика</small></div><div className={styles.track}><i style={{ width: '50%' }} /></div>
                    <div className={styles.paper}><h3 className={styles.question}>3x + 4 = 19 &nbsp;·&nbsp; x = ?</h3><div className={styles.answers}>{[3, 4, 5, 7].map(n => <button type="button" key={n} aria-pressed={answer === n} className={answer === n ? n === 5 ? styles.yes : styles.no : undefined} onClick={() => setAnswer(n)}>{n}</button>)}</div><div className={styles.result} role="status">{answer === null ? 'Жауабыңды таңда' : answer === 5 ? 'Дұрыс! 3 × 5 + 4 = 19' : '19-дан 4-ті азайт та, 3-ке бөл.'}</div></div>
                  </div>}
                  {active === 2 && <div className={styles.box}>
                    <div className={styles.between}><h3>Сәлем, Айдана!</h3><small>Жеке кабинет</small></div><div className={styles.lesson}><div><small>Бүгінгі сабақ</small><h3>Алгебра</h3></div><button type="button" className={styles.gold} onClick={() => select(3, true)}>Сабақты ашу →</button></div><b>Сабақтар</b><div className={styles.topic}>01 &nbsp; Сандар <small>Аяқталды ✓</small></div><div className={styles.topic}>02 &nbsp; Сызықтық теңдеулер <small>12 мин</small></div><div className={styles.topic}>03 &nbsp; Функциялар <small>18 мин</small></div>
                  </div>}
                  {active === 3 && <VideoLesson />}
                  {active === 4 && <ProgressScreen />}
                </div>
              </div>
            </div>
            <div className={styles.base} />
          </div>
          <figcaption className={styles.caption}><span aria-live="polite">0{active + 1} / 05 · {steps[active][0]}</span><div className={styles.controls}><button type="button" aria-label="Алдыңғы қадам" onClick={() => select(active - 1)}><ArrowLeft size={20} /></button><button type="button" aria-label="Келесі қадам" ref={next} onClick={() => select(active + 1)}><ArrowRight size={20} /></button></div></figcaption>
        </figure>
        <div className={styles.mobileAction}>{action}</div>
      </div>
    </div>
  </section>
}
