export type FAQSettings = {
  enabled: boolean
  heading: [string, string]
  description: string
  whatsapp_label: string
  whatsapp_message: string
  default_id: string | null
}

export type FAQQuestion = { id: string; question: string; answer: string }
export type FAQItem = FAQQuestion & { published: boolean }
export type FAQRecord = FAQItem & { position: number; created_at: string; updated_at: string }
export type FAQContent = { settings: FAQSettings; items: FAQQuestion[] }
export type FAQDraft = { settings: FAQSettings; items: FAQItem[] }
export type FAQState = { revision: number; settings: FAQSettings; items: FAQRecord[] }

export function faqDefault(items: FAQQuestion[], selected: string | null) {
  return items.find(item => item.id === selected)?.id ?? items[0]?.id ?? null
}
