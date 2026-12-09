import type Database from 'better-sqlite3'
import type { ShippingAddress } from '@/lib/order-types'

type Row = Omit<ShippingAddress, 'is_default'> & { is_default: number }
const toAddress = (r: Row): ShippingAddress => ({ ...r, is_default: r.is_default === 1 })
const COLUMNS = 'id, label, company, contact_name, street, postal_code, city, country, phone, is_default'

// Archived addresses stay readable for the orders that used them, but are no longer offered
export function listShippingAddresses(db: Database.Database): ShippingAddress[] {
  return (db.prepare(`SELECT ${COLUMNS} FROM shipping_addresses WHERE archived = 0 ORDER BY is_default DESC, label COLLATE NOCASE`)
    .all() as Row[]).map(toAddress)
}

export function getShippingAddress(db: Database.Database, id: number): ShippingAddress | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM shipping_addresses WHERE id = ?`).get(id) as Row | undefined
  return row ? toAddress(row) : null
}

export function getDefaultShippingAddressId(db: Database.Database): number | null {
  return (db.prepare('SELECT id FROM shipping_addresses WHERE is_default = 1 AND archived = 0').get() as { id: number } | undefined)?.id ?? null
}

export type ShippingAddressInput = Omit<ShippingAddress, 'id'>

// One address is the default at most: setting it here clears it on the others
export function saveShippingAddress(db: Database.Database, input: ShippingAddressInput, id?: number): number | null {
  return db.transaction(() => {
    const values = [input.label, input.company, input.contact_name, input.street, input.postal_code, input.city, input.country, input.phone, input.is_default ? 1 : 0]
    let savedId: number
    if (id) {
      const r = db.prepare(`UPDATE shipping_addresses SET label = ?, company = ?, contact_name = ?, street = ?, postal_code = ?, city = ?, country = ?, phone = ?, is_default = ?
        WHERE id = ? AND archived = 0`).run(...values, id)
      if (r.changes === 0) return null
      savedId = id
    } else {
      const r = db.prepare(`INSERT INTO shipping_addresses (label, company, contact_name, street, postal_code, city, country, phone, is_default)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...values)
      savedId = Number(r.lastInsertRowid)
    }
    if (input.is_default) db.prepare('UPDATE shipping_addresses SET is_default = 0 WHERE id != ?').run(savedId)
    return savedId
  })()
}

// Orders keep pointing at a removed address, so it is archived instead of deleted
export function archiveShippingAddress(db: Database.Database, id: number): boolean {
  return db.prepare('UPDATE shipping_addresses SET archived = 1, is_default = 0 WHERE id = ? AND archived = 0').run(id).changes > 0
}

function text(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string') return undefined
  return v.trim().slice(0, max) || null
}

export function validateShippingAddress(body: unknown): { ok: true; value: ShippingAddressInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Ongeldige invoer' }
  const b = body as Record<string, unknown>
  const fields = {
    label: text(b.label, 100),
    company: text(b.company, 200),
    contact_name: text(b.contact_name, 200),
    street: text(b.street, 500),
    postal_code: text(b.postal_code, 30),
    city: text(b.city, 100),
    country: text(b.country, 100),
    phone: text(b.phone, 50),
  }
  if (Object.values(fields).some(v => v === undefined)) return { ok: false, error: 'Ongeldige tekstvelden' }
  if (!fields.label) return { ok: false, error: 'Geef het adres een naam' }
  if (!fields.street || !fields.city || !fields.country) return { ok: false, error: 'Straat, plaats en land zijn verplicht' }
  return {
    ok: true,
    value: {
      ...(fields as Record<keyof typeof fields, string | null>),
      label: fields.label, street: fields.street, city: fields.city, country: fields.country,
      is_default: b.is_default === true,
    },
  }
}

// The lines as they go on a label: company, attention, street (may be multi-line), postcode + city, country
export function addressLines(a: ShippingAddress): string[] {
  return [
    a.company,
    a.contact_name ? `Attn. ${a.contact_name}` : null,
    ...a.street.split('\n'),
    [a.postal_code, a.city].filter(Boolean).join(' '),
    a.country,
    a.phone ? `Tel. ${a.phone}` : null,
  ].map(l => l?.trim()).filter((l): l is string => !!l)
}

// Our own details for customs and the supplier: settings keys, all optional
export const COMPANY_SETTING_KEYS = ['company_name', 'company_vat', 'company_eori', 'company_phone'] as const
export type CompanyDetails = Record<(typeof COMPANY_SETTING_KEYS)[number], string>

export function getCompanyDetails(db: Database.Database): CompanyDetails {
  const rows = db.prepare(`SELECT key, value FROM settings WHERE key IN (${COMPANY_SETTING_KEYS.map(() => '?').join(', ')})`)
    .all(...COMPANY_SETTING_KEYS) as { key: string; value: string }[]
  const details = Object.fromEntries(COMPANY_SETTING_KEYS.map(k => [k, ''])) as CompanyDetails
  for (const r of rows) details[r.key as keyof CompanyDetails] = r.value.trim()
  return details
}
