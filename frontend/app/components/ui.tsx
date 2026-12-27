'use client'

import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

/* -------------------------------------------------------------------------- */
/* Button                                                                     */
/* -------------------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'danger-ghost'
type ButtonSize = 'sm' | 'md' | 'lg'

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer'

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover active:scale-[0.98]',
  secondary: 'bg-surface text-foreground border border-border shadow-xs hover:bg-surface-muted active:scale-[0.98]',
  outline: 'border border-border bg-transparent text-foreground hover:bg-surface-muted active:scale-[0.98]',
  ghost: 'text-muted hover:bg-surface-muted hover:text-foreground',
  danger: 'bg-danger text-primary-foreground shadow-sm hover:brightness-95 active:scale-[0.98]',
  'danger-ghost': 'text-danger hover:bg-danger-soft',
}

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-11 px-5 text-[0.95rem]',
}

export function Button({
  variant = 'primary',
  size = 'md',
  asChild = false,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  asChild?: boolean
}) {
  const classes = cx(buttonBase, buttonVariants[variant], buttonSizes[size], className)

  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ className?: string }>
    return cloneElement(child, { className: cx(classes, child.props.className) })
  }

  return (
    <button className={classes} {...props}>
      {children}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* Inputs                                                                     */
/* -------------------------------------------------------------------------- */

const fieldBase =
  'w-full rounded-lg border border-border bg-surface text-foreground placeholder:text-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(fieldBase, 'h-10 px-3 text-sm', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(fieldBase, 'px-3 py-2.5 text-sm leading-relaxed', className)} {...props} />
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(fieldBase, 'h-10 px-3 text-sm', className)} {...props}>
      {children}
    </select>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  const fieldId = useId()
  const control = isValidElement(children) ? children as ReactElement<{ id?: string; 'aria-labelledby'?: string; 'aria-describedby'?: string }> : null
  const controlId = control?.props.id ?? fieldId
  return (
    <label htmlFor={controlId} className="flex min-w-0 max-w-full flex-col gap-1.5">
      <span id={`${fieldId}-label`} className="text-sm font-medium text-foreground">{label}</span>
      {control ? cloneElement(control, {
        id: controlId,
        'aria-labelledby': control.props['aria-labelledby'] ?? `${fieldId}-label`,
        'aria-describedby': [control.props['aria-describedby'], hint ? `${fieldId}-hint` : undefined].filter(Boolean).join(' ') || undefined,
      }) : children}
      {hint && <span id={`${fieldId}-hint`} className="text-xs text-muted">{hint}</span>}
    </label>
  )
}

/* -------------------------------------------------------------------------- */
/* Surfaces                                                                   */
/* -------------------------------------------------------------------------- */

export function Card({
  children,
  className,
  interactive = false,
}: {
  children: ReactNode
  className?: string
  interactive?: boolean
}) {
  return (
    <div
      className={cx(
        'min-w-0 rounded-2xl border border-border bg-surface p-5 shadow-xs',
        interactive && 'transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-primary/30',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger'
  className?: string
  children: ReactNode
}) {
  const tones: Record<string, string> = {
    neutral: 'bg-surface-muted text-muted border border-border',
    primary: 'bg-primary-soft text-primary',
    success: 'bg-success-soft text-success-foreground',
    warning: 'bg-warning-soft text-warning-foreground',
    danger: 'bg-danger-soft text-danger',
  }
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* Feedback / states                                                          */
/* -------------------------------------------------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return (
    <div className="flex justify-center py-12" role="status" aria-label="Жүктелуде">
      <div className={cx('size-6 rounded-full border-2 border-border border-t-primary animate-spin', className)} />
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('animate-pulse rounded-lg bg-surface-muted', className)} />
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface py-16 text-center">
      {icon && <div className="flex size-12 items-center justify-center rounded-full bg-surface-muted text-muted">{icon}</div>}
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {hint && <p className="mx-auto max-w-sm text-sm text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-2xl border border-danger/20 bg-danger-soft px-5 py-4 text-sm font-medium text-danger">
      {message}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Composition helpers                                                        */
/* -------------------------------------------------------------------------- */

export function FadeIn({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode
  delay?: number
  className?: string
}) {
  return (
    <div className={cx('animate-fade-in', className)} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1.5">
        {eyebrow && (
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">{eyebrow}</p>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-foreground text-balance sm:text-3xl">{title}</h1>
        {description && <p className="max-w-2xl text-sm leading-relaxed text-muted text-pretty">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'primary',
}: {
  label: string
  value: string | number
  hint?: string
  icon?: ReactNode
  tone?: 'primary' | 'success' | 'warning' | 'danger'
}) {
  const tones: Record<string, string> = {
    primary: 'bg-primary-soft text-primary',
    success: 'bg-success-soft text-success-foreground',
    warning: 'bg-warning-soft text-warning-foreground',
    danger: 'bg-danger-soft text-danger',
  }
  return (
    <Card className="flex items-start justify-between gap-4">
      <div className="space-y-1">
        <p className="text-sm font-medium text-muted">{label}</p>
        <p className="text-3xl font-bold tracking-tight text-foreground">{value}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {icon && <div className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl', tones[tone])}>{icon}</div>}
    </Card>
  )
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-surface-muted', className)}>
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-500"
        style={{ width: `${pct}%` }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      />
    </div>
  )
}

export function Avatar({ 
  name, 
  className,
  size = 'md'
}: { 
  name: string
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeClasses = {
    sm: 'size-8 text-xs',
    md: 'size-10 text-sm',
    lg: 'size-12 text-base'
  }
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <div
      className={cx(
        'flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-primary',
        sizeClasses[size],
        className,
      )}
      aria-hidden="true"
    >
      {initials || '?'}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  children,
  closeDisabled = false,
  wide = false,
  side = false,
  initialFocus,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  closeDisabled?: boolean
  wide?: boolean
  side?: boolean
  initialFocus?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  const locked = useRef(closeDisabled)
  useEffect(() => { close.current = onClose; locked.current = closeDisabled }, [onClose, closeDisabled])
  useEffect(() => {
    if (!open) return
    const trigger = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
    ) ?? []).filter(el => el.getClientRects().length > 0)
    const frame = requestAnimationFrame(() => ((initialFocus ? panel.current?.querySelector<HTMLElement>(initialFocus) : null) ?? focusable()[0] ?? panel.current)?.focus())
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!locked.current) close.current()
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      const first = items[0]
      const last = items[items.length - 1]
      if (!first) { event.preventDefault(); panel.current?.focus(); return }
      if (!panel.current?.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault(); (event.shiftKey ? last : first).focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = overflow
      if (trigger?.isConnected) trigger.focus()
    }
  }, [open, initialFocus])
  if (!open) return null
  return (
    <div
      className={`fixed inset-0 z-50 flex items-start overflow-y-auto bg-foreground/50 backdrop-blur-sm ${side?"justify-end":"justify-center p-4 sm:p-8"}`}
      onClick={closeDisabled ? undefined : onClose}
    >
      <div
        ref={panel}
        tabIndex={-1}
        className={`w-full ${side?'max-w-lg min-h-dvh':wide?'max-w-[1440px] rounded-2xl':'max-w-lg rounded-2xl'} border border-border bg-surface shadow-2xl animate-fade-in`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id={titleId} className="min-w-0 break-words text-base font-semibold text-foreground">{title}</h2>
          <button type="button" disabled={closeDisabled} onClick={onClose} className="shrink-0 rounded-lg p-2 text-muted transition-colors hover:text-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary" aria-label="Жабу">
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function DropdownMenu({
  open,
  onClose,
  items,
  position = 'right',
}: {
  open: boolean
  onClose: () => void
  items: Array<{
    label: string
    icon?: ReactNode
    onClick: () => void
    destructive?: boolean
    divider?: boolean
  }>
  position?: 'left' | 'right'
}) {
  const menu = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose }, [onClose])
  useEffect(() => {
    if (!open) return
    const trigger = document.activeElement as HTMLElement | null
    const buttons = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    const frame = requestAnimationFrame(() => buttons()[0]?.focus())
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') event.preventDefault()
        close.current()
        return
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const entries = buttons()
      const index = entries.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length
      entries[next]?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKeyDown)
      if (trigger?.isConnected) trigger.focus()
    }
  }, [open])
  if (!open) return null

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        ref={menu}
        role="menu"
        aria-label="Әрекеттер"
        className={cx(
          'absolute top-full z-50 mt-1 min-w-40 rounded-lg border border-border bg-surface shadow-lg',
          position === 'right' ? 'right-0' : 'left-0',
        )}
      >
        {items.map((item, idx) => (
          <div key={idx}>
            {item.divider && <div className="my-1 h-px bg-border" />}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                item.onClick()
                onClose()
              }}
              className={cx(
                'flex w-full items-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                item.destructive
                  ? 'text-danger hover:bg-danger-soft'
                  : 'text-foreground hover:bg-surface-muted',
              )}
            >
              {item.icon && <span className="flex-shrink-0">{item.icon}</span>}
              {item.label}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}

export function DeletionConfirmModal({
  open, onClose, onConfirm, title, description, courseName, warning, isLoading,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  description: string
  courseName: string
  warning?: string
  isLoading?: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} closeDisabled={isLoading}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{description}</p>
        <p className="break-words rounded-lg bg-surface-muted px-4 py-3 text-sm font-medium">«{courseName}»</p>
        {warning && <p className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{warning}</p>}
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isLoading}>Бас тарту</Button>
          <Button type="button" variant="danger" onClick={onConfirm} disabled={isLoading}>
            {isLoading ? 'Өшірілуде…' : 'Өшіру'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
