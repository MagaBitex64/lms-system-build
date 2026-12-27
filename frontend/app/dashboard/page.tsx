'use client'

import useSWR from 'swr'
import { useAuth } from '@/lib/auth'
import { fetcher } from '@/lib/api'
import { Spinner } from '@/components/ui'
import type { ListingCourse } from '@/components/course-listing'
import { AdminDashboardHome } from './admin-home'
import StudentHome from './student-home'
import TeacherHome from './teacher-home'

export default function DashboardPage() {
  const { user } = useAuth()

  const isStudent = user?.role === 'student'
  const isTeacher = user?.role === 'teacher'
  const isAdmin = user?.role === 'admin'

  const mine = useSWR<ListingCourse[]>(isTeacher ? '/courses/mine' : null, fetcher)

  const firstName = user?.full_name?.split(' ')[0] ?? ''

  if (!user) return <Spinner className="mt-20" />

  if (isAdmin) return <AdminDashboardHome />

  /* -------------------------------------------------------------- Student */
  if (isStudent) return <StudentHome firstName={firstName} />

  return <TeacherHome firstName={firstName} courses={mine.data} loading={mine.isLoading} error={Boolean(mine.error)} />
}
