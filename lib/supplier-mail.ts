import type Database from 'better-sqlite3'
import type { OrderInput, ShippingMethod } from '@/lib/order-types'
import { addressLines, getCompanyDetails, getShippingAddress } from '@/lib/shipping'

interface TemplateField {
  name: string
  type: 'text' | 'number' | 'select' | 'fixed' | 'price'
  unit?: string
  fixedValue?: string
  currency?: string
  shared: boolean
}

export interface SupplierMailDraft {
  to: string
  subject: string
  html: string
}

const FREIGHT: Record<ShippingMethod, string> = { air: 'air freight', sea: 'sea freight', rail: 'rail freight' }
const listing = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

const CURRENCY: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', CNY: '¥' }
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function fieldValue(field: TemplateField, specs: Record<string, string>): string {
  if (field.type === 'fixed') return field.fixedValue ?? ''
  const v = (specs[field.name] ?? '').trim()
  if (!v) return ''
  if (field.type === 'number' && field.unit) return `${v} ${field.unit}`
  if (field.type === 'price') return `${CURRENCY[field.currency || ''] ?? ''}${v}`
  return v
}

// "New order 202612": the subject the supplier can file the order under
export const supplierMailSubject = (orderDate: string) => `New order ${orderDate.slice(0, 4)}${orderDate.slice(5, 7)}`

// Order mail to the supplier: a table with every line, its quantity and the product specs that
// are marked for the supplier ("Fabrikant" in the template). Internal fields stay out. Below it how
// to ship (one method, or a quotation for each when several are ticked), where to, and our details.
export function buildSupplierMail(db: Database.Database, order: OrderInput, fromName: string): SupplierMailDraft | null {
  const { supplier_id: supplierId, order_date: orderDate, lines } = order
  const supplier = db.prepare('SELECT contact_name, contact_email FROM suppliers WHERE id = ?').get(supplierId) as
    { contact_name: string | null; contact_email: string | null } | undefined
  if (!supplier) return null

  const productStmt = db.prepare(`
    SELECT p.name, p.specs, st.fields AS template_fields
    FROM products p LEFT JOIN spec_templates st ON st.id = p.spec_template_id
    WHERE p.id = ?
  `)

  const columns: string[] = []
  const rows = lines.map(line => {
    const product = line.product_id !== null
      ? productStmt.get(line.product_id) as { name: string; specs: string | null; template_fields: string | null } | undefined
      : undefined
    const values: Record<string, string> = {}
    if (product?.template_fields) {
      let fields: TemplateField[] = []
      let specs: Record<string, string> = {}
      try { fields = JSON.parse(product.template_fields) } catch { /* no fields */ }
      try { specs = JSON.parse(product.specs || '{}') } catch { /* no specs */ }
      for (const f of fields) {
        if (!f.shared || !f.name) continue
        const v = fieldValue(f, specs)
        if (!v) continue
        if (!columns.includes(f.name)) columns.push(f.name)
        values[f.name] = v
      }
    }
    return {
      item: product?.name || line.supplier_description || '',
      // Only the supplier's own code: our SKU means nothing to them
      code: line.supplier_code || '',
      values,
      quantity: line.quantity,
    }
  })

  const th = 'border:1px solid #ccc;padding:6px 10px;text-align:left;background:#f2f2f2;'
  const td = 'border:1px solid #ccc;padding:6px 10px;text-align:left;'
  const tdNum = 'border:1px solid #ccc;padding:6px 10px;text-align:right;'
  const withCode = rows.some(r => r.code)
  const headers = ['Item', ...(withCode ? ['Code'] : []), ...columns, 'Quantity']
  const firstName = supplier.contact_name?.trim().split(/\s+/)[0]
  const total = rows.reduce((s, r) => s + r.quantity, 0)

  const methods = (order.shipping_methods ?? []).map(m => FREIGHT[m])
  const shipping = methods.length === 1
    ? `<p>Please ship by ${methods[0]}.</p>`
    : methods.length > 1
      ? `<p>Please send us a quotation for shipping by ${listing(methods)}, so we can choose.</p>`
      : ''
  const address = order.shipping_address_id ? getShippingAddress(db, order.shipping_address_id) : null
  const company = getCompanyDetails(db)
  const details = [
    company.company_name,
    company.company_vat && `VAT number: ${company.company_vat}`,
    company.company_eori && `EORI number: ${company.company_eori}`,
    company.company_phone && `Phone: ${company.company_phone}`,
  ].filter(Boolean) as string[]
  const block = (title: string, items: string[]) => items.length
    ? `<p><strong>${title}</strong><br>${items.map(escapeHtml).join('<br>')}</p>`
    : ''

  const html = [
    `<p>Hi ${escapeHtml(firstName || 'there')},</p>`,
    '<p>We would like to place the following order:</p>',
    '<table style="border-collapse:collapse;font-size:14px;">',
    `<thead><tr>${headers.map(h => `<th style="${th}">${escapeHtml(h)}</th>`).join('')}</tr></thead>`,
    '<tbody>',
    ...rows.map(r => `<tr>${[
      `<td style="${td}">${escapeHtml(r.item)}</td>`,
      ...(withCode ? [`<td style="${td}">${escapeHtml(r.code)}</td>`] : []),
      ...columns.map(c => `<td style="${td}">${escapeHtml(r.values[c] ?? '')}</td>`),
      `<td style="${tdNum}">${r.quantity.toLocaleString('en-US')}</td>`,
    ].join('')}</tr>`),
    `<tr><td style="${td}" colspan="${headers.length - 1}"><strong>Total</strong></td><td style="${tdNum}"><strong>${total.toLocaleString('en-US')}</strong></td></tr>`,
    '</tbody></table>',
    shipping,
    block('Shipping address', address ? addressLines(address) : []),
    block('Our details', details),
    '<p>Could you please confirm the order and let us know the expected shipping date?</p>',
    `<p>Kind regards,<br>${escapeHtml(fromName)}</p>`,
  ].join('')

  return { to: supplier.contact_email || '', subject: supplierMailSubject(orderDate), html }
}
