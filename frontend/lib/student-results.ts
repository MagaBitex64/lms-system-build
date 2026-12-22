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
  crop_x?: number
  crop_y?: number
  zoom?: number
}

export type AdminStudentResult = StudentResult & { published: boolean; position: number; uploaded: boolean; updated_at: string }

const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? ''
export function resultPhoto(path: string | null) {
  return path?.startsWith('/public/') ? base + path : path ?? undefined
}
