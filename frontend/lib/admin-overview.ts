import { BookOpen, ClipboardList, GraduationCap, History, House, LayoutTemplate, Settings, Trophy, Users, UsersRound } from 'lucide-react'

export const overviewGroups = [
  { title: '', links: [{ href: '/dashboard', label: 'Шолу', icon: House }] },
  { title: 'ОҚУ ҮДЕРІСІ', links: [
    { href: '/admin', label: 'Оқушылар', icon: UsersRound },
    { href: '/admin?tab=teachers', label: 'Мұғалімдер', icon: GraduationCap },
    { href: '/teacher', label: 'Курстар', icon: BookOpen },
    { href: '/admin?tab=groups', label: 'Топтар', icon: Users },
    { href: '/ent-trial', label: 'Сынақ ҰБТ', icon: ClipboardList },
    { href: '/top', label: 'Рейтинг', icon: Trophy },
  ] },
  { title: 'БАСҚАРУ', links: [
    { href: '/admin/landing?tab=leads', label: 'Өтінімдер', icon: ClipboardList },
    { href: '/admin/landing', label: 'Лендинг', icon: LayoutTemplate },
    { href: '/admin/audit-logs', label: 'Әрекеттер журналы', icon: History },
    { href: '/settings', label: 'Баптаулар', icon: Settings },
  ] },
]
export const overviewLinks = overviewGroups.flatMap(group => group.links)
export const overviewApi = '/admin/dashboard/'
export const periods = { '7': 'Соңғы 7 күн', '30': 'Соңғы 30 күн', '90': 'Соңғы 3 ай', '365': 'Соңғы жыл' } as const
export type Period = keyof typeof periods
export type Activity = { date: string; previous_date: string; current: number; previous: number }
export type CourseShare = { id: number; title: string; count: number }
export type Analytics = {
  previous_start: string; start: string; end: string; students: number; active: number; previous_active: number
  leads: number; previous_leads: number; lead_series: number[]; participations: number; course_count: number
  courses: CourseShare[]; activity: Activity[]
}
export type RecentLead = {
  id: number; name: string; audience_label: string; format_label: string; course: string
  status: keyof typeof leadStatuses; created_at: string
}
export type LeadSummary = { new_count: number; recent: RecentLead[]; unread: RecentLead[] }
export const leadStatuses = {
  new: 'Жаңа', contacted: 'Байланыста', no_answer: 'Жауап бермеді', consulted: 'Кеңес берілді',
  enrolled: 'Тіркелді', declined: 'Бас тартты', archived: 'Мұрағат', closed: 'Жабылды',
}
export const leadHref = (id: number) => '/admin/landing?tab=leads&lead=' + id
export const personHref = (kind: 'student' | 'teacher', id: number) => kind === 'student'
  ? '/admin?student=' + id : '/admin?tab=teachers&person=' + id
const fullDate = new Intl.DateTimeFormat('kk-KZ', { timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const months = ['қаң.', 'ақп.', 'нау.', 'сәу.', 'мам.', 'мау.', 'шіл.', 'там.', 'қыр.', 'қаз.', 'қар.', 'жел.']
export const dateTime = (value: string) => fullDate.format(new Date(value))
export function dayLabel(value: string) {
  const [, month, day] = value.split('-').map(Number)
  return day + ' ' + months[month - 1]
}
export const count = (value: number) => value.toLocaleString('kk-KZ')
