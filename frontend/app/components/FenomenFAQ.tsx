'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { faqDefault, type FAQContent } from '@/lib/faq'
import styles from './fenomen-faq.module.css'

function WhatsAppMark() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path fill="currentColor" d="M12 2a9.7 9.7 0 0 0-8.4 14.6L2.2 22l5.5-1.4A9.8 9.8 0 1 0 12 2Zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-3.2.9.9-3.1-.2-.3A8 8 0 1 1 12 19.7Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-1.9-1.2 7.1 7.1 0 0 1-1.3-1.7c-.1-.2 0-.4.1-.5l.4-.5.2-.4c.1-.2 0-.4 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.3.3-.8.8-.8 1.8 0 1.1.7 2.1.9 2.4.1.2 1.8 2.8 4.3 3.9.6.3 1.1.4 1.5.5.6.2 1.2.2 1.7.1.5-.1 1.4-.6 1.6-1.1.2-.6.2-1.1.1-1.2-.1-.2-.3-.2-.5-.3Z" />
    </svg>
  )
}

export default function FenomenFAQ({ content, dark, whatsapp, preview = false }: {
  content: FAQContent
  dark: boolean
  whatsapp?: string
  preview?: boolean
}) {
  const { items, settings } = content
  const [choice, setChoice] = useState<string | null | undefined>()
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const open = choice === null || items.some(item => item.id === choice)
    ? choice
    : faqDefault(items, settings.default_id)

  useEffect(() => {
    const container = list.current
    if (!container || typeof IntersectionObserver === 'undefined'
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting)
      visible.forEach((entry, index) => {
        entry.target.animate(
          [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 410, delay: Math.min(index, 6) * 38, easing: 'ease-out', fill: 'backwards' },
        )
        observer.unobserve(entry.target)
      })
    })
    for (const row of container.children) observer.observe(row)
    return () => observer.disconnect()
  }, [items])

  if (!settings.enabled || !items.length) return null
  const href = whatsapp
    ? 'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent(settings.whatsapp_message)
    : '#contact'

  return (
    <section id={preview ? undefined : 'faq'} className={styles.section} data-theme={dark ? 'dark' : 'light'} aria-labelledby={id}>
      <div className={styles.container}>
        <div className={styles.layout}>
          <div className={styles.intro}>
            <h2 id={id}>{settings.heading[0]}<br />{' '}<span>{settings.heading[1]}</span></h2>
            <p>{settings.description}</p>
            <a className={styles.cta} href={href} target={whatsapp ? '_blank' : undefined}
              rel={whatsapp ? 'noopener noreferrer' : undefined} onClick={preview ? event => event.preventDefault() : undefined}>
              {whatsapp && <WhatsAppMark />}
              {whatsapp ? settings.whatsapp_label : 'Тегін кеңес алу'}
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
          <div ref={list}>
            {items.map(item => {
              const expanded = item.id === open
              const answerId = id + '-' + item.id
              return (
                <div className={styles.row} key={item.id}>
                  <h3>
                    <button type="button" className={styles.question} aria-controls={answerId} aria-expanded={expanded}
                      onClick={() => setChoice(expanded ? null : item.id)}>
                      <span>{item.question}</span>
                      <span className={styles.plus} aria-hidden="true" />
                    </button>
                  </h3>
                  <div className={styles.answer} id={answerId} aria-hidden={!expanded} inert={!expanded}>
                    <div><p>{item.answer}</p></div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
