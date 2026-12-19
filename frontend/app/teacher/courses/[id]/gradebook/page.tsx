'use client'
import { useParams } from 'next/navigation'
import { CourseGradebook } from '@/components/course-gradebook'
export default function GradebookPage() {
  const params = useParams()
  return <CourseGradebook courseId={params.id as string} />
}
