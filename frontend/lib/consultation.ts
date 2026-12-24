export const audiences = ['grade10','grade11','graduate','parent'] as const
export const formats = ['online','offline','undecided'] as const
export type Audience = typeof audiences[number]
export type StudyFormat = typeof formats[number]
export type LeadPath = 'quiz' | 'quick'
export type ConsultationConfig = {
  enabled:boolean; quick_enabled:boolean; title:[string,string,string]
  description:string; parent_description:string; audience_question:string; format_question:string
  parent_question:string; contact_question:string; quick_question:string
  audiences:Record<Audience,string>; formats:Record<StudyFormat,string>; parent_undecided:string
  submit_label:string; success_title:string; success_message:string; whatsapp:string; whatsapp_message:string
}
export const utmFields = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'] as const
export const audienceLabels: Record<Audience,string> = {grade10:'10-сынып',grade11:'11-сынып',graduate:'Мектеп түлегі',parent:'Ата-ана'}
export const formatLabels: Record<StudyFormat,string> = {online:'Онлайн',offline:'Офлайн',undecided:'Әлі шешкен жоқпын'}
