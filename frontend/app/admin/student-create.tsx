'use client'

import { useRef, useState, type FormEvent } from 'react'
import { UserPlus } from 'lucide-react'
import { api } from '@/lib/api'
import { Button, ErrorState, Field, Input, Modal } from '@/components/ui'

export function TemporaryPassword({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return <div className="space-y-4"><p>Аккаунт құрылды. Бұл уақытша құпиясөз тек осы терезеде көрсетіледі. Алғашқы кіргенде оны ауыстыру қажет.</p>
    <code className="block break-all rounded-lg bg-surface-muted p-4">{value}</code>
    <Button onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true) }}>Құпиясөзді көшіру</Button>
    {copied && <p role="status">Көшірілді</p>}
  </div>
}

export function StudentCreate({ close, created }: { close: () => void; created: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = new FormData(event.currentTarget)
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api<{ temporary_password: string }>('/admin/users', {
        body: { full_name: form.get('full_name'), email: form.get('email'), role: 'student' },
      })
      setPassword(result.temporary_password)
      created()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Оқушыны қосу мүмкін болмады.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return <Modal open onClose={close} title="Оқушы қосу" closeDisabled={busy}>
    {password ? <TemporaryPassword value={password} /> : <form onSubmit={submit} autoComplete="off" className="space-y-4">
      <Field label="Аты-жөні"><Input name="full_name" required minLength={2} /></Field>
      <Field label="Электрондық пошта"><Input name="email" type="email" required /></Field>
      {error && <ErrorState message={error} />}
      <Button type="submit" disabled={busy} className="w-full"><UserPlus size={16} />{busy ? 'Қосылуда…' : 'Оқушыны қосу'}</Button>
    </form>}
  </Modal>
}
