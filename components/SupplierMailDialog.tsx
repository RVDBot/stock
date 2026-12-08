'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiFetch } from '@/lib/api'

interface Props {
  // The order as it is on screen (same shape as the order API payload, with id)
  order: Record<string, unknown> & { id?: number }
  onSending: () => void
  onFailed: () => void
  onSent: () => void
  onClose: () => void
}

const btn = 'text-[12px] font-medium px-3 py-1.5 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-3 transition-all duration-150'
const inputClass = 'w-full text-[13px] px-3 py-2 rounded-lg bg-surface-0 border border-border-subtle text-text-primary'
const labelClass = 'text-[11px] text-text-tertiary font-semibold uppercase tracking-wider w-20 shrink-0'

const TOOLS: { command: string; label: string; title: string; className?: string }[] = [
  { command: 'bold', label: 'B', title: 'Vet (⌘B)', className: 'font-bold' },
  { command: 'italic', label: 'I', title: 'Cursief (⌘I)', className: 'italic' },
  { command: 'underline', label: 'U', title: 'Onderstrepen (⌘U)', className: 'underline' },
  { command: 'insertUnorderedList', label: '• Lijst', title: 'Opsomming' },
]

export default function SupplierMailDialog({ order, onSending, onFailed, onSent, onClose }: Props) {
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [from, setFrom] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const editor = useRef<HTMLDivElement>(null)

  useEffect(() => {
    apiFetch('/api/orders/supplier-mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...order, action: 'preview' }),
    }).then(r => r.json()).then(data => {
      if (data.error) { setError(data.error); return }
      setTo(data.to || '')
      setSubject(data.subject || '')
      setFrom(data.from)
      // The editor is uncontrolled: set its content once, the user edits it from there
      if (editor.current) editor.current.innerHTML = data.html
      setLoaded(true)
    }).catch(() => setError('De mail kon niet worden opgesteld'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !sending) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sending, onClose])

  function exec(command: string) {
    editor.current?.focus()
    document.execCommand(command)
  }

  async function send() {
    const html = editor.current?.innerHTML || ''
    setError('')
    setSending(true)
    onSending()
    try {
      const res = await apiFetch('/api/orders/supplier-mail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...order, action: 'send', to: to.trim(), subject, html }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Versturen mislukt')
        onFailed()
        return
      }
      onSent()
    } catch {
      setError('Versturen mislukt. Probeer het opnieuw.')
      onFailed()
    } finally {
      setSending(false)
    }
  }

  const canSend = loaded && !sending && to.trim() !== '' && subject.trim() !== ''

  // Rendered in <body>: inside the animated order form, `fixed` would be relative to the form
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => !sending && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supplier-mail-title"
        className="bg-surface-1 rounded-2xl border border-border-subtle p-5 w-full max-w-6xl max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 id="supplier-mail-title" className="text-[14px] font-semibold text-text-primary">Mail fabrikant</h2>
          <button onClick={onClose} disabled={sending} className={btn}>Sluiten</button>
        </div>

        <div className="space-y-2 mb-3">
          <div className="flex items-center gap-3">
            <span className={labelClass}>Van</span>
            <span className={`text-[13px] ${from ? 'text-text-secondary' : 'text-warning'}`}>
              {from ?? (loaded ? 'Mail is nog niet ingesteld: vul de SMTP-gegevens in bij Instellingen' : '…')}
            </span>
          </div>
          <label className="flex items-center gap-3">
            <span className={labelClass}>Aan</span>
            <input type="email" value={to} onChange={e => setTo(e.target.value)} className={inputClass} placeholder="Geen contactadres bij deze fabrikant, vul er een in" />
          </label>
          <label className="flex items-center gap-3">
            <span className={labelClass}>Onderwerp</span>
            <input type="text" value={subject} onChange={e => setSubject(e.target.value)} className={inputClass} />
          </label>
        </div>

        <div className="flex items-center gap-1 mb-2">
          {TOOLS.map(t => (
            <button
              key={t.command}
              type="button"
              title={t.title}
              // Keep the selection in the editor while clicking the toolbar
              onMouseDown={e => e.preventDefault()}
              onClick={() => exec(t.command)}
              className={`text-[12px] min-w-8 px-2 py-1 rounded-md bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-3 ${t.className ?? ''}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!loaded && !error && <p className="text-[13px] text-text-tertiary mb-2">Mail opstellen…</p>}
        {/* White like a mail client, so what you type is what the supplier sees. No React
            children inside: its content is set once and then belongs to the user. */}
        <div
          ref={editor}
          contentEditable={loaded && !sending}
          aria-label="Inhoud van de mail"
          className="flex-1 min-h-[280px] overflow-auto rounded-lg border border-border-subtle bg-white p-4 text-[14px] text-black outline-none focus:border-accent [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_table]:mb-3"
        />


        {error && <p className="text-danger text-[12px] mt-3">{error}</p>}

        <div className="flex items-center justify-between gap-2 mt-4">
          <p className="text-[12px] text-text-tertiary">Na versturen wordt het concept geplaatst als bestelling.</p>
          <button
            onClick={send}
            disabled={!canSend}
            className="text-[12px] font-medium px-4 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40 transition-all duration-150"
          >
            {sending ? 'Versturen…' : 'Versturen en plaatsen'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
