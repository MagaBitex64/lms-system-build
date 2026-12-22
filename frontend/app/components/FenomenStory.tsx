'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import './fenomen-story.css'

const scenes = [
  { tab: 'Нәтиже', first: 'Дайындаламын,', second: 'бірақ балым өспейді.', solution: 'Қай тақырыптан қате кетеді?', description: 'Апталық сынақ тестінен кейін жиі қателесетін тақырыбыңды анықта. Келесі сабақты содан баста.', demo: 'Сынақ тестінің нәтижесі' },
  { tab: 'Жоспар', first: 'Тақырып көп.', second: 'Неден бастаймын?', solution: 'Бүгінге бір тақырып таңда.', description: 'Алдымен қысқа бейнесабақты көр. Сосын бірнеше есеп шығар да, соңында өзіңді тестпен тексер.', demo: 'Бүгінгі жоспар' },
  { tab: 'Қайталау', first: 'Бүгін түсіндім.', second: 'Ертең ұмытамын.', solution: 'Еске түсіріп көр.', description: 'Ертең дәптеріңді ашпай тұрып, бір есепті өз бетіңше шығар. Содан кейін жауабыңды тексер.', demo: 'Қайталау • Алгебра' },
  { tab: 'Қолдау', first: 'Түсінбей қалсам,', second: 'кімнен сұраймын?', solution: 'Мұғалімге дәл сол тұсты көрсет.', description: 'Есептің қай қадамында тоқтағаныңды жаз. Мұғаліммен бірге талдап, келесі есепті өзің шығарып көр.', demo: 'Мұғаліммен диалог' },
]

const plan = [['Бейнесабақ', '10'], ['Есеп шығару', '15'], ['Шағын тест', '10'], ['Қатемен жұмыс', '5']]

function ResultsGraph({ progress }: { progress: number }) {
  const gradient = useId()
  const points = [0, 1, 2, 3, 4].map(i => [20 + 95 * i, 138 + [0, -6, 2, -2, -4][i] - [0, 0, 0, 38, 100][i] * progress])
  const curve = 'M20 138' + points.slice(1).map(([x, y], i) => ` C${x - 55} ${points[i][1]} ${x - 39} ${y} ${x} ${y}`).join('')
  return <>
    <svg className="story-graph" viewBox="0 0 420 216" role="img" aria-label="Алғашқы үш аптада балл бір деңгейде, кейін өсе бастайды. Шартты мысал.">
      <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#11b8df" stopOpacity=".38" /><stop offset="1" stopColor="#11b8df" stopOpacity="0" /></linearGradient></defs>
      <path d="M16 42H404M16 87H404M16 132H404M16 177H404" stroke="var(--story-line)" strokeDasharray="4 4" />
      <path d={curve + 'V177H20Z'} fill={`url(#${gradient})`} />
      <path d={curve} fill="none" stroke="var(--story-blue)" strokeWidth="4" strokeLinecap="round" />
      {points.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={i === 4 ? 9 : 5} fill={i === 4 ? '#ffd02c' : 'var(--story-surface)'} stroke="var(--story-blue)" strokeWidth="3" />)}
      <text x="16" y="205">1-апта</text><text x="210" y="205" textAnchor="middle">3-апта</text><text x="404" y="205" textAnchor="end">5-апта</text>
    </svg>
    <div className="story-note"><i className="story-dot" />Қайталау керек тақырып: квадрат теңдеулер</div>
  </>
}

export default function FenomenStory({ dark }: { dark: boolean }) {
  const story = useRef<HTMLElement>(null)
  const pin = useRef<HTMLDivElement>(null)
  const [manual, setManual] = useState(false)
  const [current, setCurrent] = useState(0)
  const [progress, setProgress] = useState(0)
  const [choice, setChoice] = useState<number | null>(null)
  const scene = scenes[current]

  useEffect(() => {
    const section = story.current
    const stage = pin.current
    if (!section || !stage) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const short = window.matchMedia('(max-height: 710px) and (max-width: 700px), (max-height: 599px), (max-width: 309px)')
    let frame = 0
    let free = false

    function read() {
      frame = 0
      if (free || !section || !stage) return
      const distance = section.offsetHeight - stage.offsetHeight
      if (distance <= 0) return
      const position = Math.max(0, Math.min(3.999, -section.getBoundingClientRect().top / distance * 4))
      setCurrent(Math.floor(position))
      setProgress(Math.min(1, position * 1.65))
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(read)
    }
    function layout() {
      free = reduce.matches || short.matches
      setManual(free)
      if (free) setProgress(1)
      else queue()
    }
    layout()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', layout, { passive: true })
    reduce.addEventListener('change', layout)
    short.addEventListener('change', layout)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', queue)
      window.removeEventListener('resize', layout)
      reduce.removeEventListener('change', layout)
      short.removeEventListener('change', layout)
    }
  }, [])

  function go(index: number) {
    if (index < 0) return
    if (index >= scenes.length) {
      (story.current?.nextElementSibling ?? document.getElementById('process-title'))?.scrollIntoView({ behavior: manual ? 'instant' : 'smooth', block: 'start' })
      return
    }
    if (manual) {
      setCurrent(index)
      setProgress(1)
      story.current?.scrollIntoView({ behavior: 'instant', block: 'start' })
      return
    }
    const section = story.current
    const stage = pin.current
    if (!section || !stage) return
    const distance = section.offsetHeight - stage.offsetHeight
    const top = window.scrollY + section.getBoundingClientRect().top + distance * (index + .46) / 4
    window.scrollTo({ top, behavior: 'instant' })
  }

  return <section id="story" className="fenomen-story" ref={story} data-theme={dark ? 'dark' : 'light'} data-manual={manual} aria-labelledby="fenomen-story-title">
    <div className="story-pin" ref={pin}>
      <div className="story-center story-wrap">
        <article className="story-copy">
          <h2 id="fenomen-story-title" className="story-kicker">Саған таныс па?</h2>
          <div key={current} className="story-words">
            <h3>{scene.first}<br /><em>{scene.second}</em></h3>
            <div className="story-solution"><h4>{scene.solution}</h4><p>{scene.description}</p></div>
          </div>
        </article>
        <div className="story-demo">
          <div key={current} className="story-panel">
            <div className="story-row"><strong>{scene.demo}</strong><span className="story-sample">Мысал</span></div>
            {current === 0 && <ResultsGraph progress={progress} />}
            {current === 1 && <div className="story-plan">{plan.map(([title, duration], i) => <div className="story-task" key={title} style={{ animationDelay: `${i * 45}ms` }}><span>0{i + 1}</span>{title}<small>{duration} мин</small></div>)}</div>}
            {current === 2 && <>
              <div className="story-formula">2x + 6 = 18</div>
              <div className="story-quiz">{[4, 6, 9, 12].map((value, i) => <button type="button" key={value} aria-pressed={choice === value} className={`story-answer ${choice === value ? value === 6 ? 'right' : 'wrong' : ''}`} onClick={() => setChoice(value)}><span>{'ABCD'[i]}</span>{value}</button>)}</div>
              <div className="story-explain" role="status">{choice === null ? 'x неге тең? Жауабыңды таңда.' : choice === 6 ? 'Дұрыс! 2 × 6 + 6 = 18.' : 'Екі жақтан да 6-ны азайт. 2x = 12. Енді 2-ге бөл.'}</div>
            </>}
            {current === 3 && <div className="story-chat">
              <div className="story-bubble mine">Неге екі жақтан да 6-ны азайтамыз?</div>
              <div className="story-bubble"><b>Мұғалім</b>Теңдік сақталуы үшін екі жаққа да бірдей амал қолданамыз. Сонда сол жақта не қалады?</div>
              <div className="story-bubble mine">2x қалады! Енді 12-ні 2-ге бөлемін.</div>
            </div>}
          </div>
        </div>
      </div>
      <div className="story-controls story-wrap">
        <nav aria-label="Қиындықты таңда">{scenes.map(({ tab }, i) => <button type="button" key={tab} aria-current={current === i ? 'step' : undefined} data-complete={i <= current} onClick={() => go(i)}><span>0{i + 1}</span>{tab}</button>)}</nav>
        <div className="story-actions"><button type="button" className="story-circle" aria-label="Алдыңғы" disabled={current === 0} onClick={() => go(current - 1)}><ArrowLeft size={20} /></button><button type="button" className="story-circle story-next" aria-label={current === 3 ? 'Келесі бөлім' : 'Келесі'} onClick={() => go(current + 1)}><ArrowRight size={20} /></button></div>
      </div>
    </div>
  </section>
}
