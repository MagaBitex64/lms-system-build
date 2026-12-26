import type { FAQContent } from "./faq"
import type { ConsultationConfig } from "./consultation"
import type { Branch } from "./branches"
import type { StudentResult } from "./student-results"
export type HeroConfig = { title: string; second: string; description: string; trial_label: string; courses_label: string; features: [string,string][] }
export type Stat = { value: number; suffix: string; label: string; published: boolean }
export type TeacherProfile = { id: string; full_name: string; display_name: string; subjects: string; years: number | null; qualification: string; education: string; achievements: string; method: string; founder: boolean; published: boolean; photo: string | null; crop_x: number; crop_y: number; zoom: number }
export type SectionKey = 'hero' | 'story' | 'steps' | 'results' | 'teachers'
export type LandingContent = { consultation: ConsultationConfig; hero: HeroConfig; stats: Stat[]; teachers: TeacherProfile[]; branches: Branch[]; sections: {key: SectionKey; published: boolean}[] }
export type PublicLandingContent = LandingContent & { faq?: FAQContent | null }
export type Graduate = StudentResult & {published:boolean;crop_x:number;crop_y:number;zoom:number}
export type LandingState = { results:Graduate[]; live_results:Graduate[]; draft: LandingContent; published: LandingContent; revision: number; history?: {id:number; actor_name:string; changed_sections:string[]; created_at:string}[] }
export const sectionLabels: Record<SectionKey,string> = {hero:'Басты экран',story:'Қиындықтар мен шешімдер',steps:'Оқу барысы',results:'Түлектердің нәтижелері',teachers:'Мұғалімдер'}
export const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
export function teacherPhoto(path: string | null) { return path?.startsWith('/public/') ? apiBase + path : path ?? undefined }
