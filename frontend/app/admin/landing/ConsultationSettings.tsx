import { audiences, formats, type ConsultationConfig } from '@/lib/consultation'
import { Input } from '../../components/ui'

export default function ConsultationSettings({value,onChange}:{value:ConsultationConfig;onChange:(value:ConsultationConfig)=>void}){
  const fields = [
    ['description','Сипаттама'],['parent_description','Ата-анаға арналған сипаттама'],
    ['audience_question','Бірінші сұрақ'],['format_question','Оқу форматы туралы сұрақ'],
    ['parent_question','Ата-анаға арналған сұрақ'],['contact_question','Байланыс қадамы'],
    ['quick_question','Жедел өтінім тақырыбы'],['parent_undecided','Ата-анаға арналған жауап'],
    ['submit_label','Жіберу батырмасы'],['success_title','Растау тақырыбы'],['success_message','Растау хабарламасы'],
    ['whatsapp','WhatsApp нөмірі (тек сандар)'],['whatsapp_message','WhatsApp хабарламасы'],
  ] as const
  return <div className="space-y-4">
    <h2 className="text-xl font-bold">Тегін кеңес · Баптаулар</h2>
    <div className="flex flex-wrap gap-4">
      <label><input type="checkbox" checked={value.enabled} onChange={e=>onChange({...value,enabled:e.target.checked})}/> Бөлімді көрсету</label>
      <label><input type="checkbox" checked={value.quick_enabled} onChange={e=>onChange({...value,quick_enabled:e.target.checked})}/> Жедел өтінім</label>
    </div>
    <div className="grid gap-3 md:grid-cols-3">{value.title.map((line,i)=><label key={i}>Тақырып · {i+1}<Input maxLength={36} value={line} onChange={e=>{const title=[...value.title] as ConsultationConfig['title'];title[i]=e.target.value;onChange({...value,title})}}/></label>)}</div>
    <div className="grid gap-3 md:grid-cols-2">{fields.map(([key,label])=><label key={key}>{label}<Input value={value[key]} onChange={e=>onChange({...value,[key]:e.target.value})}/></label>)}</div>
    <h3 className="font-semibold">Жауаптар</h3>
    <div className="grid gap-3 md:grid-cols-2">
      {audiences.map((key,i)=><label key={key}>Санат · {i+1}<Input maxLength={80} value={value.audiences[key]} onChange={e=>onChange({...value,audiences:{...value.audiences,[key]:e.target.value}})}/></label>)}
      {formats.map((key,i)=><label key={key}>Оқу форматы · {i+1}<Input maxLength={80} value={value.formats[key]} onChange={e=>onChange({...value,formats:{...value.formats,[key]:e.target.value}})}/></label>)}
    </div>
  </div>
}
