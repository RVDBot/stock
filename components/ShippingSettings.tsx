'use client'

import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'
import type { ShippingAddress } from '@/lib/order-types'

const inputClass = 'w-full text-[13px] px-3 py-2 rounded-lg bg-surface-0 border border-border-subtle text-text-primary'
const labelClass = 'text-[11px] text-text-tertiary font-semibold uppercase tracking-wider block mb-1'
const primaryBtn = 'text-[12px] font-medium px-4 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40 transition-all duration-150'
const secondaryBtn = 'text-[12px] font-medium px-3 py-1.5 rounded-lg bg-surface-2 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-3 disabled:opacity-40 transition-all duration-150'

const COMPANY_FIELDS = [
  { key: 'company_name', label: 'Bedrijfsnaam', placeholder: 'Officiële naam' },
  { key: 'company_vat', label: 'Btw-nummer', placeholder: 'NL…B01' },
  { key: 'company_eori', label: 'EORI-nummer', placeholder: 'NL…' },
  { key: 'company_phone', label: 'Telefoon', placeholder: '+31 …' },
] as const

type Form = Omit<ShippingAddress, 'id'> & { id?: number }
const EMPTY: Form = { label: '', company: '', contact_name: '', street: '', postal_code: '', city: '', country: '', phone: '', is_default: false }

// Our details and the addresses an order can ship to; both go into the order mail to the supplier
export default function ShippingSettings() {
  const [company, setCompany] = useState<Record<string, string>>({})
  const [companySaving, setCompanySaving] = useState(false)
  const [companyMsg, setCompanyMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [addresses, setAddresses] = useState<ShippingAddress[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function loadAddresses() {
    apiFetch('/api/shipping-addresses').then(r => r.json())
      .then(data => setAddresses(Array.isArray(data) ? data : []))
      .catch(() => {})
  }

  useEffect(() => {
    apiFetch('/api/settings').then(r => r.json()).then(data => {
      const s = data.settings || {}
      setCompany(Object.fromEntries(COMPANY_FIELDS.map(f => [f.key, s[f.key] || ''])))
    }).catch(() => {})
    loadAddresses()
  }, [])

  async function saveCompany() {
    setCompanySaving(true)
    setCompanyMsg(null)
    try {
      const settings = Object.fromEntries(COMPANY_FIELDS.map(f => [f.key, (company[f.key] || '').trim()]))
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      })
      setCompanyMsg(res.ok ? { ok: true, text: 'Opgeslagen' } : { ok: false, text: 'Opslaan mislukt' })
    } catch {
      setCompanyMsg({ ok: false, text: 'Opslaan mislukt' })
    } finally {
      setCompanySaving(false)
    }
  }

  async function saveAddress(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setError('')
    try {
      const res = await apiFetch('/api/shipping-addresses', {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Opslaan mislukt'); return }
      setForm(null)
      loadAddresses()
    } catch {
      setError('Opslaan mislukt')
    } finally {
      setSaving(false)
    }
  }

  async function remove(a: ShippingAddress) {
    if (!confirm(`Adres "${a.label}" verwijderen? Bestellingen die het al gebruiken houden het.`)) return
    await apiFetch('/api/shipping-addresses', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id }),
    })
    if (form?.id === a.id) setForm(null)
    loadAddresses()
  }

  const set = (patch: Partial<Form>) => setForm(f => (f ? { ...f, ...patch } : f))
  const field = (key: 'label' | 'company' | 'contact_name' | 'postal_code' | 'city' | 'country' | 'phone', label: string, opts: { placeholder?: string; required?: boolean; span?: string } = {}) => (
    <div className={opts.span}>
      <label className={labelClass} htmlFor={`addr-${key}`}>{label}{opts.required && ' *'}</label>
      <input id={`addr-${key}`} className={inputClass} value={form?.[key] ?? ''} required={opts.required} placeholder={opts.placeholder} onChange={e => set({ [key]: e.target.value })} />
    </div>
  )

  return (
    <>
      <div className="bg-surface-1 rounded-2xl border border-border-subtle p-5">
        <h2 className="text-[14px] font-semibold text-text-primary mb-1">Bedrijfsgegevens</h2>
        <p className="text-text-tertiary text-[12px] mb-3">Staan onder de bestelmail aan de fabrikant, voor de douanepapieren.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          {COMPANY_FIELDS.map(f => (
            <div key={f.key}>
              <label className={labelClass} htmlFor={f.key}>{f.label}</label>
              <input id={f.key} className={inputClass} value={company[f.key] ?? ''} placeholder={f.placeholder} onChange={e => setCompany(c => ({ ...c, [f.key]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button className={primaryBtn} disabled={companySaving} onClick={saveCompany}>{companySaving ? 'Opslaan...' : 'Opslaan'}</button>
          {companyMsg && <span className={`text-[12px] ${companyMsg.ok ? 'text-success' : 'text-danger'}`}>{companyMsg.text}</span>}
        </div>
      </div>

      <div className="bg-surface-1 rounded-2xl border border-border-subtle p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-semibold text-text-primary">Verzendadressen</h2>
          {!form && <button className={secondaryBtn} onClick={() => { setError(''); setForm({ ...EMPTY, is_default: addresses.length === 0 }) }}>+ Adres toevoegen</button>}
        </div>

        {addresses.length === 0 && !form && (
          <p className="text-text-tertiary text-[13px]">Nog geen verzendadressen. Voeg er een toe om het bij een bestelling te kunnen kiezen.</p>
        )}

        <div className="space-y-2">
          {addresses.map(a => (
            <div key={a.id} className="flex flex-wrap items-start justify-between gap-3 bg-surface-0 rounded-xl border border-border-subtle px-4 py-3">
              <div className="min-w-0 text-[12px] text-text-secondary">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-[13px] font-semibold text-text-primary">{a.label}</span>
                  {a.is_default && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-accent/10 text-accent border border-accent/20">Standaard</span>}
                </div>
                {[a.company, a.contact_name, a.street.replace(/\n/g, ', '), [a.postal_code, a.city].filter(Boolean).join(' '), a.country, a.phone].filter(Boolean).join(' · ')}
              </div>
              <div className="flex gap-1 shrink-0">
                <button className={secondaryBtn} onClick={() => { setError(''); setForm({ ...a }) }}>Wijzigen</button>
                <button className="text-[12px] font-medium px-3 py-1.5 rounded-lg text-danger hover:bg-danger/10 transition-all duration-150" onClick={() => remove(a)}>Verwijder</button>
              </div>
            </div>
          ))}
        </div>

        {form && (
          <form onSubmit={saveAddress} className="mt-3 bg-surface-0 rounded-xl border border-border-subtle p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
              {field('label', 'Naam', { placeholder: 'Bijv. Magazijn Utrecht', required: true, span: 'col-span-2' })}
              {field('company', 'Bedrijf', { placeholder: 'Optioneel', span: 'col-span-2' })}
              {field('contact_name', 'T.a.v.', { placeholder: 'Optioneel', span: 'col-span-2' })}
              {field('phone', 'Telefoon', { placeholder: 'Optioneel', span: 'col-span-2' })}
              <div className="col-span-2 sm:col-span-4">
                <label className={labelClass} htmlFor="addr-street">Straat en huisnummer *</label>
                <textarea id="addr-street" rows={2} required className={inputClass} value={form.street} onChange={e => set({ street: e.target.value })} placeholder="Tweede regel voor unit of dock mag" />
              </div>
              {field('postal_code', 'Postcode')}
              {field('city', 'Plaats', { required: true })}
              {field('country', 'Land', { placeholder: 'Netherlands', required: true, span: 'col-span-2' })}
            </div>
            <label className="flex items-center gap-2 text-[13px] text-text-secondary mb-3">
              <input type="checkbox" checked={form.is_default} onChange={e => set({ is_default: e.target.checked })} />
              Standaardadres voor nieuwe bestellingen
            </label>
            <p className="text-text-tertiary text-[12px] mb-3">Het adres gaat zo in de mail naar de fabrikant, dus schrijf het land in het Engels.</p>
            {error && <p className="text-danger text-[12px] mb-3">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" className={primaryBtn} disabled={saving}>{saving ? 'Opslaan...' : 'Opslaan'}</button>
              <button type="button" className={secondaryBtn} onClick={() => setForm(null)}>Annuleren</button>
            </div>
          </form>
        )}
      </div>
    </>
  )
}
