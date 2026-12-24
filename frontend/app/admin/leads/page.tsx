import { redirect } from 'next/navigation'

export default function AdminLeadsPage(){
  redirect('/admin/landing?tab=leads')
}
