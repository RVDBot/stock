'use client'

import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'

const inputClass = 'w-full text-[13px] px-3 py-2 rounded-lg bg-surface-0 border border-border-subtle text-text-primary'
const labelClass = 'text-[11px] text-text-tertiary font-semibold uppercase tracking-wider block mb-1'
const primaryBtn = 'text-[12px] font-medium px-4 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40 transition-all duration-150'
const secondaryBtn = 'text-[12px] font-medium px-3 py-1.5 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-3 disabled:opacity-40 transition-all duration-150'

// SMTP for the order mail to suppliers. Defaults match the Proton Bridge on the server.
export default function MailSettings() {
  const [expanded, setExpanded] = useState(false)
  const [host, setHost] = useState('172.17.0.1')
  const [port, setPort] = useState('1025')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [hasPassword, setHasPassword] = useState(false)
  const [fromName, setFromName] = useState('Speed Rope Shop')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    apiFetch('/api/settings').then(r => r.json()).then(data => {
      const s = data.settings || {}
      if (s.smtp_host) setHost(s.smtp_host)
      if (s.smtp_port) setPort(s.smtp_port)
      setUser(s.smtp_user || '')
      if (s.mail_from_name) setFromName(s.mail_from_name)
      setHasPassword(s.has_smtp_password === '1')
    }).catch(() => {})
  }, [])

  async function save(): Promise<boolean> {
    setSaving(true)
    setMsg(null)
    try {
      const settings: Record<string, string> = { smtp_host: host.trim(), smtp_port: port.trim(), smtp_user: user.trim(), mail_from_name: fromName.trim() }
      if (password) settings.smtp_password = password
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      })
      if (!res.ok) { setMsg({ ok: false, text: 'Opslaan mislukt' }); return false }
      if (password) { setHasPassword(true); setPassword('') }
      setMsg({ ok: true, text: 'Opgeslagen' })
      return true
    } finally {
      setSaving(false)
    }
  }

  async function test() {
    if (!(await save())) return
    setTesting(true)
    try {
      const res = await apiFetch('/api/mail/test', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      setMsg(res.ok ? { ok: true, text: 'Verbinding werkt' } : { ok: false, text: data.error || 'Verbinding mislukt' })
    } finally {
      setTesting(false)
    }
  }

  const configured = !!user && hasPassword

  return (
    <div className="bg-surface-1 rounded-2xl border border-border-subtle p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-[14px] font-semibold text-text-primary">Mail versturen</h2>
          <span className={`w-2.5 h-2.5 rounded-full ${configured ? 'bg-success' : 'bg-danger'} shrink-0`} title={configured ? 'Ingesteld' : 'Niet ingesteld'} />
        </div>
        <button onClick={() => setExpanded(!expanded)} className={secondaryBtn}>{expanded ? 'Sluiten' : 'Wijzigen'}</button>
      </div>
      {expanded && (
        <div className="mt-4">
          <p className="text-text-tertiary text-[12px] mb-3">
            Voor de bestelmail aan fabrikanten. Op de server loopt dat via de Proton Bridge (host 172.17.0.1, poort 1025), net als in cs-assistant.
            Gebruiker is je Proton-adres; het wachtwoord is het bridge-wachtwoord, niet je Proton-wachtwoord.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
            <div className="col-span-2">
              <label className={labelClass} htmlFor="smtp-host">SMTP-host</label>
              <input id="smtp-host" className={inputClass} value={host} onChange={e => setHost(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="smtp-port">Poort</label>
              <input id="smtp-port" type="number" className={inputClass} value={port} onChange={e => setPort(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="mail-from">Naam afzender</label>
              <input id="mail-from" className={inputClass} value={fromName} onChange={e => setFromName(e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className={labelClass} htmlFor="smtp-user">Gebruiker (afzenderadres)</label>
              <input id="smtp-user" type="email" className={inputClass} value={user} onChange={e => setUser(e.target.value)} placeholder="ruben@speedropeshop.com" />
            </div>
            <div className="col-span-2">
              <label className={labelClass} htmlFor="smtp-password">Wachtwoord</label>
              <input id="smtp-password" type="password" className={inputClass} value={password} onChange={e => setPassword(e.target.value)} placeholder={hasPassword ? 'Bewaard (typ om te wijzigen)' : 'Bridge-wachtwoord'} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className={primaryBtn} disabled={saving || testing} onClick={save}>{saving && !testing ? 'Opslaan...' : 'Opslaan'}</button>
            <button className={secondaryBtn} disabled={saving || testing || !user || (!hasPassword && !password)} onClick={test}>
              {testing ? 'Testen...' : 'Opslaan en testen'}
            </button>
            {msg && <span className={`text-[12px] ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
