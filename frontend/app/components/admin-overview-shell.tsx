'use client'

import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useSearchParams } from 'next/navigation'
import { Bell, Menu, Moon, PanelLeft, Search, Sun, X } from 'lucide-react'
import useSWR from 'swr'
import { fetcher } from '@/lib/api'
import { overviewApi, overviewGroups, overviewLinks, leadHref, personHref, count, dateTime, type LeadSummary } from '@/lib/admin-overview'
import type { User } from '@/lib/auth'
import { Modal } from './ui'
import ProfileMenu from './profile-menu'
import styles from './admin-overview-shell.module.css'

const preferenceEvent = 'fenomen-admin-preference'
function subscribe(listener: () => void) {
  window.addEventListener(preferenceEvent, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(preferenceEvent, listener)
    window.removeEventListener('storage', listener)
  }
}
function usePreference(key: string, value: string) {
  const enabled = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(key) === value } catch { return false }
  }, () => false)
  return [enabled, () => {
    try {
      if (enabled) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
      window.dispatchEvent(new Event(preferenceEvent))
    } catch { /* Storage can be unavailable in private browsing. */ }
  }] as const
}
type SearchHit = { id: number; title: string; kind: 'student' | 'teacher' | 'course' }
const labels = { student: 'Оқушы', teacher: 'Мұғалім', course: 'Курс' }

function GlobalSearch({ close }: { close: () => void }) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const term = query.trim()
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(term), 250)
    return () => clearTimeout(timeout)
  }, [term])
  const active = term.length >= 2 && term === debounced
  const matches = useSWR<SearchHit[]>(active ? overviewApi + 'search?q=' + encodeURIComponent(debounced) : null, fetcher)
  const routes = (term ? overviewLinks.filter(link => link.label.toLowerCase().includes(term.toLowerCase())) : overviewLinks.slice(0, 5))
  return <Modal open title="Платформа бойынша іздеу" onClose={close} initialFocus="[type=search]">
    <input type="search" maxLength={100} aria-label="Іздеу" placeholder="Оқушы, мұғалім немесе курс" className={styles.searchInput}
      value={query} onChange={event => setQuery(event.target.value)} />
    <div className={styles.searchResults} aria-live="polite">
      {routes.map(link => <Link key={link.href} href={link.href} onClick={close}>{link.label}<small>Бөлім</small></Link>)}
      {term.length >= 2 && (!active || matches.isLoading) && <p>Ізделуде…</p>}
      {active && matches.error && <p>Деректерді жүктеу мүмкін болмады <button type="button" onClick={() => matches.mutate()}>Қайталап көру</button></p>}
      {active && matches.data?.map(item => <Link key={item.kind + item.id} onClick={close}
        href={item.kind === 'course' ? '/courses/' + item.id : personHref(item.kind, item.id)}>{item.title}<small>{labels[item.kind]}</small></Link>)}
      {active && !routes.length && matches.data?.length === 0 && <p>Ештеңе табылмады</p>}
    </div>
  </Modal>
}

export function AdminOverviewShell(props: { user: User; logout: () => Promise<void>; children: ReactNode }) {
  return <Suspense fallback={<p className="p-6" role="status">Жүктелуде…</p>}><AdminShell {...props} /></Suspense>
}

function AdminShell({ user, logout, children }: { user: User; logout: () => Promise<void>; children: ReactNode }) {
  const path = usePathname()
  const params = useSearchParams()
  const [closed, toggleClosed] = usePreference('fenomen.admin.sidebar', 'mini')
  const [dark, toggleTheme] = usePreference('fenomen.theme.v1', 'dark')
  const [drawer, setDrawer] = useState(false)
  const [search, setSearch] = useState(false)
  const [notifications, setNotifications] = useState(false)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const drawerPanel = useRef<HTMLElement>(null)
  const queue = useSWR<LeadSummary>(overviewApi + 'leads', fetcher, { refreshInterval: 30000 })
  const dashboard = path === '/dashboard'
  const match = (href: string) => {
    const [route, query] = href.split('?')
    if (route === '/admin') return path === route && (params.get('tab') ?? '') === (new URLSearchParams(query).get('tab') ?? '')
    if (route === '/admin/landing') return path === route && ((params.get('tab') === 'leads') === (query === 'tab=leads'))
    return path === route || (route === '/teacher' && /^\/courses(?:\/|$)/.test(path)) || path.startsWith(route + '/')
  }
  const section = overviewLinks.find(link => match(link.href))?.label ?? (path === '/profile' ? 'Профиль' : 'Басқару')
  function closeDrawer() {
    setDrawer(false)
    requestAnimationFrame(() => toggle.current?.focus())
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setNotifications(false)
        setDrawer(false)
        setSearch(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!drawer) return
    const frame = requestAnimationFrame(() => drawerPanel.current?.querySelector('button')?.focus())
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const desktop = window.matchMedia('(min-width: 901px)')
    function resized() { if (desktop.matches) setDrawer(false) }
    desktop.addEventListener('change', resized)
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = previous
      desktop.removeEventListener('change', resized)
    }
  }, [drawer])
  return <div className={styles.shell + " platform-ui admin-ui"} data-theme={dark ? 'dark' : 'light'} data-mini={closed} data-drawer={drawer}>
    {drawer && <button type="button" aria-label="Мәзірді жабу" tabIndex={-1} className={styles.shade} onClick={closeDrawer} />}
    <aside ref={drawerPanel} className={styles.sidebar} aria-label="Негізгі мәзір" role={drawer ? 'dialog' : undefined} aria-modal={drawer || undefined}
      onKeyDown={event => {
        if (!drawer) return
        if (event.key === 'Escape') { event.preventDefault(); closeDrawer() }
        if (event.key !== 'Tab') return
        const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled])'))
          .filter(node => node.tabIndex >= 0 && node.getClientRects().length)
        const first = nodes[0], last = nodes.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}>
      <div className={styles.brand}>
        <Link href="/dashboard" onClick={() => drawer && closeDrawer()} aria-label="FENOMEN"><Image src="/logo.jpg" width={36} height={36} alt="" /><b>FENOMEN</b></Link>
        {drawer && <button type="button" className={styles.close} aria-label="Мәзірді жабу" onClick={closeDrawer}><X size={19} /></button>}
      </div>
      <nav>
        {overviewGroups.map(group => <div key={group.title}>
          {group.title && <p>{group.title}</p>}
          {group.links.map(({ href, label, icon: Icon }) => <Link href={href} key={href} className={styles.navLink}
            aria-label={label} title={label} aria-current={match(href) ? 'page' : undefined} onClick={() => drawer && closeDrawer()}>
            <Icon size={18} aria-hidden="true" /><span>{label}</span>
            {label === 'Өтінімдер' && !queue.error && !!queue.data?.new_count && <em aria-label="Жаңа өтінімдер">{count(queue.data.new_count)}</em>}
          </Link>)}
        </div>)}
      </nav>
      <div className={styles.profile}><ProfileMenu user={user} onLogout={logout} /></div>
    </aside>
    <div className={styles.main} inert={drawer}>
      <header className={styles.header}>
        <button type="button" ref={toggle} onClick={() => {
          if (window.matchMedia('(max-width: 900px)').matches) setDrawer(true)
          else toggleClosed()
        }} className={styles.icon} aria-label="Мәзір" title="Мәзір"><PanelLeft className={styles.desktopIcon} size={19} /><Menu className={styles.mobileIcon} size={19} /></button>
        <span className={styles.crumb}><Link href="/dashboard">Басқару панелі</Link><span aria-hidden="true">/</span><b>{section}</b></span>
        <button type="button" ref={searchTrigger} className={styles.search} onClick={() => { setNotifications(false); setSearch(true) }} aria-label="Іздеу"><Search size={18} /><span>Іздеу</span><kbd>⌘ / Ctrl K</kbd></button>
        <button type="button" className={styles.icon} onClick={toggleTheme} aria-pressed={dark} aria-label="Тақырыпты ауыстыру">{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
        <button type="button" className={styles.icon} onClick={() => setNotifications(true)} aria-label="Хабарламалар"><Bell size={19} />
          {!queue.error && !!queue.data?.new_count && <i className={styles.dot} />}
        </button>
      </header>
      <main className={dashboard ? styles.dashboard : styles.content}>{children}</main>
    </div>
    {search && <GlobalSearch close={() => { setSearch(false); searchTrigger.current?.focus() }} />}
    {notifications && <Modal open title="Хабарламалар" onClose={() => setNotifications(false)}>
      <div className={styles.searchResults}>
        {queue.isLoading ? <p>Жүктелуде…</p> : queue.error ? <p>Деректерді жүктеу мүмкін болмады <button type="button" onClick={() => queue.mutate()}>Қайталап көру</button></p>
          : queue.data?.unread.length ? <>
            {queue.data.unread.map(lead => <Link key={lead.id} href={leadHref(lead.id)} onClick={() => setNotifications(false)}>{lead.name || 'Жаңа өтінім'}<small>{dateTime(lead.created_at)}</small></Link>)}
            <Link href="/admin/landing?tab=leads" onClick={() => setNotifications(false)}>Барлық өтінімдер</Link>
          </> : <p>Жаңа хабарламалар жоқ</p>}
      </div>
    </Modal>}
  </div>
}
