import { redirect } from 'next/navigation'

export default function StudentResultsPage() {
  redirect('/admin/landing?tab=results')
}
