import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { initSchema } from '@/lib/db'
import { buildSupplierMail, supplierMailSubject } from '@/lib/supplier-mail'
import { htmlToText, isEmailAddress } from '@/lib/mailer'
import { saveShippingAddress } from '@/lib/shipping'
import type { OrderLineInput } from '@/lib/order-types'

const order = (lines: OrderLineInput[]) => ({ supplier_id: 1, order_date: '2026-12-08', lines })

let db: Database.Database

beforeEach(() => {
  db = new Database(':memory:')
  initSchema(db)
  db.prepare("INSERT INTO suppliers (id, name, lead_time_days, contact_name, contact_email) VALUES (1, 'Fab', 30, 'Lily Chen', 'lily@fab.cn')").run()
  const fields = JSON.stringify([
    { name: 'Length', type: 'number', unit: 'm', shared: true },
    { name: 'Colour', type: 'select', shared: true },
    { name: 'Material', type: 'fixed', fixedValue: 'PVC', shared: true },
    { name: 'Price', type: 'price', currency: 'USD', shared: true },
    { name: 'Margin', type: 'number', shared: false },
  ])
  db.prepare("INSERT INTO spec_templates (id, supplier_id, name, fields) VALUES (1, 1, 'Rope', ?)").run(fields)
  db.prepare(`INSERT INTO products (id, woo_product_id, sku, name, supplier_id, spec_template_id, specs) VALUES
    (10, 1, 'SRP3Z', 'Speed Rope 3m black', 1, 1, '{"Length":"3","Colour":"Black","Price":"1.20","Margin":"60"}'),
    (11, 2, 'HAZ', 'Handle silver', 1, NULL, '{}')`).run()
})

describe('buildSupplierMail', () => {
  it('zet regels met aantal en alleen de specs voor de fabrikant in een tabel', () => {
    const mail = buildSupplierMail(db, order([
      { product_id: 10, quantity: 500, supplier_code: 'R-3B' },
      { product_id: 11, quantity: 200 },
      { product_id: null, quantity: 50, supplier_description: 'New rope 2.5m green' },
    ]), 'Speed Rope Shop')!
    expect(mail.to).toBe('lily@fab.cn')
    expect(mail.subject).toBe('New order 202612')
    const text = htmlToText(mail.html)
    expect(text).toContain('Hi Lily,')
    expect(text).toContain('Item\tCode\tLength\tColour\tMaterial\tPrice\tQuantity')
    expect(text).toContain('Speed Rope 3m black\tR-3B\t3 m\tBlack\tPVC\t$1.20\t500')
    expect(text).toContain('Handle silver\t\t\t\t\t\t200')
    expect(text).not.toContain('HAZ')
    expect(text).not.toContain('SRP3Z')
    expect(text).toContain('New rope 2.5m green\t\t\t\t\t\t50')
    expect(text).toContain('Total\t750')
    expect(mail.html).not.toContain('Margin')
    expect(mail.html).not.toContain('60')
    // Nothing about shipping or our details when none is set
    expect(text).not.toContain('Shipping address')
    expect(text).not.toContain('Our details')
    expect(text).not.toContain('freight')
  })

  it('vraagt een prijsopgave bij meerdere verzendwijzen en zet adres en bedrijfsgegevens erbij', () => {
    const addressId = saveShippingAddress(db, {
      label: 'Magazijn', company: 'Speed Rope Shop', contact_name: 'Ruben', street: 'Industrieweg 1\nUnit 4',
      postal_code: '1234 AB', city: 'Utrecht', country: 'Netherlands', phone: '+31 6 12345678', is_default: true,
    })!
    const set = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
    set.run('company_name', 'Speed Rope Shop B.V.')
    set.run('company_vat', 'NL001234567B01')
    set.run('company_eori', 'NL123456789')
    const mail = buildSupplierMail(db, { ...order([{ product_id: 11, quantity: 1 }]), shipping_address_id: addressId, shipping_methods: ['air', 'sea', 'rail'] }, 'Shop')!
    const text = htmlToText(mail.html)
    expect(text).toContain('Please send us a quotation for shipping by air freight, sea freight and rail freight, so we can choose.')
    expect(text).toContain('Shipping address\nSpeed Rope Shop\nAttn. Ruben\nIndustrieweg 1\nUnit 4\n1234 AB Utrecht\nNetherlands\nTel. +31 6 12345678')
    expect(text).toContain('Our details\nSpeed Rope Shop B.V.\nVAT number: NL001234567B01\nEORI number: NL123456789')
    expect(text).not.toContain('Phone:')
  })

  it('laat de kolom Code weg als geen regel een fabrikantcode heeft', () => {
    const text = htmlToText(buildSupplierMail(db, order([{ product_id: 10, quantity: 5 }]), 'Shop')!.html)
    expect(text).toContain('Item\tLength\tColour\tMaterial\tPrice\tQuantity')
    expect(text).toContain('Speed Rope 3m black\t3 m\tBlack\tPVC\t$1.20\t5')
  })

  it('vraagt om één verzendwijze als er één is gekozen', () => {
    const mail = buildSupplierMail(db, { ...order([{ product_id: 11, quantity: 1 }]), shipping_methods: ['sea'] }, 'Shop')!
    expect(htmlToText(mail.html)).toContain('Please ship by sea freight.')
  })

  it('escapet tekst uit de database', () => {
    db.prepare("UPDATE products SET name = '<b>Rope</b> & co' WHERE id = 11").run()
    const mail = buildSupplierMail(db, order([{ product_id: 11, quantity: 1 }]), 'Shop')!
    expect(mail.html).toContain('&lt;b&gt;Rope&lt;/b&gt; &amp; co')
  })

  it('geeft null voor een onbekende fabrikant', () => {
    expect(buildSupplierMail(db, { ...order([]), supplier_id: 99 }, 'Shop')).toBeNull()
  })
})

describe('mail helpers', () => {
  it('maakt het onderwerp uit de besteldatum', () => {
    expect(supplierMailSubject('2027-01-31')).toBe('New order 202701')
  })
  it('accepteert alleen één geldig adres', () => {
    expect(isEmailAddress('lily@fab.cn')).toBe(true)
    expect(isEmailAddress('a@b.c, d@e.f')).toBe(false)
    expect(isEmailAddress('geen adres')).toBe(false)
  })
})
