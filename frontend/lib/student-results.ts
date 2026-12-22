export type StudentResult = {
  id: number
  full_name: string
  score: number
  subjects: string
  initial_score: number | null
  university: string
  major: string
  quote: string
  photo: string | null
}

export type AdminStudentResult = StudentResult & { published: boolean; position: number; uploaded: boolean; updated_at: string }

const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
export function resultPhoto(path: string | null) {
  return path?.startsWith('/public/student-results/') ? base + path : path ?? undefined
}
