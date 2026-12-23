export const weekdays = ['mon','tue','wed','thu','fri','sat','sun'] as const
export type Weekday = typeof weekdays[number]
export const weekdayNames: Record<Weekday,string> = {mon:'Дүйсенбі',tue:'Сейсенбі',wed:'Сәрсенбі',thu:'Бейсенбі',fri:'Жұма',sat:'Сенбі',sun:'Жексенбі'}
export type BranchHours = Record<Weekday,[string,string] | null>
export type Branch = {id:string;city:string;heading:string;address:string;latitude:number;longitude:number;timezone:string;hours:BranchHours|null;whatsapp:string;whatsapp_message:string;route_url:string;photo:string|null;published:boolean}

export function dailyHours(): BranchHours {
  return Object.fromEntries(weekdays.map(day=>[day,['09:00','18:00']])) as BranchHours
}

export function branchOpen(branch:Branch, now:Date): boolean|null {
  if (!branch.hours) return null
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:branch.timezone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const get=(type:string)=>parts.find(part=>part.type===type)?.value??''
  const day=get('weekday').toLowerCase().slice(0,3) as Weekday
  const time=`${get('hour')}:${get('minute')}`
  const hours=branch.hours[day]
  return !!hours && hours[0]<=time && time<hours[1]
}

export function scheduleLabel(hours:BranchHours|null): string {
  if(!hours)return ''
  const first=hours.mon
  if(first&&weekdays.every(day=>hours[day]?.join()===first.join()))return `Күн сайын, ${first[0]}–${first[1]}`
  return weekdays.map(day=>`${weekdayNames[day]}: ${hours[day]?.join('–')??'Демалыс'}`).join(' · ')
}

export function routeLink(branch:Branch) {
  return branch.route_url || `https://yandex.kz/maps/?rtext=~${branch.latitude}%2C${branch.longitude}`
}
export function whatsappLink(branch:Branch) {
  return branch.whatsapp?`https://wa.me/${branch.whatsapp}?text=${encodeURIComponent(branch.whatsapp_message)}`:null
}
