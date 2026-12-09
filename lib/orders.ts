import type Database from 'better-sqlite3'
import { upsertAlias } from '@/lib/aliases'
import { getDefaultShippingAddressId } from '@/lib/shipping'
import { isInt, isPositiveInt, isDateString } from '@/lib/validate'
import { ORDER_STATUSES, SHIPPING_METHODS, type ShippingMethod, type Order, type OrderInput, type OrderLine, type OrderLineInput, type OrderStatus, type PlacedStatus } from '@/lib/order-types'

const PENDING_STATUSES = "('ordered', 'shipped')"

// Stock on its way for one product — shared by stock-status and order-calculator. Without a known
// arrival date the order is expected after the supplier's lead time (estimated = 1).
export function getPendingOrders(db: Database.Database, productId: number): { quantity: number; expected_arrival: string; estimated: boolean }[] {
  const rows = db.prepare(`
    SELECT po.quantity,
           COALESCE(o.expected_arrival, date(o.order_date, '+' || s.lead_time_days || ' days')) AS expected_arrival,
           o.expected_arrival IS NULL AS estimated
    FROM purchase_orders po
    JOIN orders o ON o.id = po.order_id
    JOIN suppliers s ON s.id = o.supplier_id
    WHERE po.product_id = ? AND o.status IN ${PENDING_STATUSES}
  `).all(productId) as { quantity: number; expected_arrival: string; estimated: number }[]
  return rows.map(r => ({ ...r, estimated: r.estimated === 1 }))
}

export function listOrders(db: Database.Database, supplierId: number, filter: 'open' | 'all'): Order[] {
  const where = filter === 'open' ? `AND status IN ${PENDING_STATUSES}` : ''
  const orders = db.prepare(`SELECT * FROM orders WHERE supplier_id = ? ${where} ORDER BY order_date DESC, id DESC`)
    .all(supplierId) as OrderRow[]
  const linesStmt = db.prepare(LINES_SQL)
  return orders.map(o => toOrder(o, linesStmt.all(o.id) as OrderLine[]))
}

type OrderRow = Omit<Order, 'lines' | 'shipping_methods'> & { shipping_methods: string }

// Shipping methods are stored as "air,sea"
const toOrder = (row: OrderRow, lines: OrderLine[]): Order => ({
  ...row,
  shipping_methods: row.shipping_methods.split(',').filter((m): m is ShippingMethod => (SHIPPING_METHODS as string[]).includes(m)),
  lines,
})
const methodsValue = (input: OrderInput) => (input.shipping_methods ?? []).join(',')

const LINES_SQL = `
  SELECT po.id, po.product_id, p.sku, p.name, po.quantity, po.supplier_code, po.supplier_description
  FROM purchase_orders po
  LEFT JOIN products p ON p.id = po.product_id
  WHERE po.order_id = ?
  ORDER BY po.id
`

// Products not published in WooCommerce yet that an order line may point to: this supplier's, plus
// those no supplier has claimed yet (saving an order with one assigns it to this supplier)
export function getUnpublishedProducts(db: Database.Database, supplierId: number): { id: number; sku: string; name: string }[] {
  return db.prepare(`
    SELECT id, sku, name FROM products
    WHERE archived = 1 AND active = 1 AND (supplier_id = ? OR supplier_id IS NULL)
    ORDER BY name
  `).all(supplierId) as { id: number; sku: string; name: string }[]
}

export function getOrder(db: Database.Database, id: number): Order | null {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as OrderRow | undefined
  if (!order) return null
  return toOrder(order, db.prepare(LINES_SQL).all(id) as OrderLine[])
}

// "Bestelling registreren" picks up where the last draft for this supplier left off, so
// drafts don't pile up; only when there is none a new, empty one is made (shipping to the default address)
export function getOrCreateDraft(db: Database.Database, supplierId: number, orderDate: string): number {
  return db.transaction(() => {
    const existing = db.prepare("SELECT id FROM orders WHERE supplier_id = ? AND status = 'draft' ORDER BY id DESC LIMIT 1")
      .get(supplierId) as { id: number } | undefined
    if (existing) return existing.id
    const r = db.prepare("INSERT INTO orders (supplier_id, order_date, status, shipping_address_id) VALUES (?, ?, 'draft', ?)")
      .run(supplierId, orderDate, getDefaultShippingAddressId(db))
    return Number(r.lastInsertRowid)
  })()
}

export function getOrderStatus(db: Database.Database, id: number): OrderStatus | null {
  return (db.prepare('SELECT status FROM orders WHERE id = ?').get(id) as { status: OrderStatus } | undefined)?.status ?? null
}

function insertLines(db: Database.Database, orderId: number, input: OrderInput, draft = false) {
  // order_date is still NOT NULL on the legacy line columns; status/arrival live on the order
  const insert = db.prepare(`
    INSERT INTO purchase_orders (order_id, supplier_id, product_id, quantity, order_date, supplier_code, supplier_description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  const assignSupplier = db.prepare('UPDATE products SET supplier_id = ? WHERE id = ? AND supplier_id IS NULL')
  for (const line of input.lines) {
    insert.run(orderId, input.supplier_id, line.product_id, line.quantity, input.order_date, line.supplier_code || null, line.supplier_description || null)
    // A draft has no side effects yet; those follow when it is placed
    if (draft) continue
    // A product picked here without a supplier (e.g. a new unpublished variant) belongs to this one
    if (line.product_id !== null) assignSupplier.run(input.supplier_id, line.product_id)
    if (line.remember && line.product_id !== null) upsertAlias(db, input.supplier_id, line.product_id, line.supplier_code, line.supplier_description)
  }
}

export function createOrder(db: Database.Database, input: OrderInput): number {
  return db.transaction(() => {
    const r = db.prepare('INSERT INTO orders (supplier_id, order_date, supplier_ref, expected_arrival, notes, shipping_address_id, shipping_methods) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(input.supplier_id, input.order_date, input.supplier_ref || null, input.expected_arrival || null, input.notes || null, input.shipping_address_id ?? null, methodsValue(input))
    const orderId = Number(r.lastInsertRowid)
    insertLines(db, orderId, input)
    return orderId
  })()
}

export function updateOrder(db: Database.Database, id: number, input: OrderInput): boolean {
  return db.transaction(() => {
    const r = db.prepare(`UPDATE orders SET supplier_id = ?, order_date = ?, supplier_ref = ?, expected_arrival = ?, notes = ?, shipping_address_id = ?, shipping_methods = ?
      WHERE id = ? AND status != 'draft'`)
      .run(input.supplier_id, input.order_date, input.supplier_ref || null, input.expected_arrival || null, input.notes || null, input.shipping_address_id ?? null, methodsValue(input), id)
    if (r.changes === 0) return false
    db.prepare('DELETE FROM purchase_orders WHERE order_id = ?').run(id)
    insertLines(db, id, input)
    return true
  })()
}

// Autosave of a draft; with place = true it becomes a real order (input must then be fully validated)
export function saveDraft(db: Database.Database, id: number, input: OrderInput, place = false): boolean {
  return db.transaction(() => {
    const r = db.prepare(`UPDATE orders SET supplier_id = ?, order_date = ?, supplier_ref = ?, expected_arrival = ?, notes = ?, shipping_address_id = ?, shipping_methods = ?, status = ?
      WHERE id = ? AND status = 'draft'`)
      .run(input.supplier_id, input.order_date, input.supplier_ref || null, input.expected_arrival || null, input.notes || null,
        input.shipping_address_id ?? null, methodsValue(input), place ? 'ordered' : 'draft', id)
    if (r.changes === 0) return false
    db.prepare('DELETE FROM purchase_orders WHERE order_id = ?').run(id)
    insertLines(db, id, input, !place)
    return true
  })()
}

// A draft only leaves draft by being placed with complete lines, never through a status change
export function setOrderStatus(db: Database.Database, id: number, status: PlacedStatus): boolean {
  return db.prepare("UPDATE orders SET status = ? WHERE id = ? AND status != 'draft'").run(status, id).changes > 0
}

export function deleteOrder(db: Database.Database, id: number): boolean {
  return db.transaction(() => {
    db.prepare('DELETE FROM purchase_orders WHERE order_id = ?').run(id)
    return db.prepare('DELETE FROM orders WHERE id = ?').run(id).changes > 0
  })()
}

export function isOrderStatus(v: unknown): v is PlacedStatus {
  return typeof v === 'string' && (ORDER_STATUSES as string[]).includes(v)
}

function optionalText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string') return undefined
  return v.trim().slice(0, max) || null
}

// A draft may be incomplete: no lines yet, lines without product or amount (amount 0)
export function validateOrderInput(body: unknown, opts: { draft?: boolean } = {}): { ok: true; value: OrderInput } | { ok: false; error: string } {
  const draft = opts.draft === true
  if (!body || typeof body !== 'object') return { ok: false, error: 'Ongeldige invoer' }
  const b = body as Record<string, unknown>
  if (!isPositiveInt(b.supplier_id)) return { ok: false, error: 'supplier_id is verplicht' }
  if (!isDateString(b.order_date)) return { ok: false, error: 'Besteldatum is verplicht (JJJJ-MM-DD)' }
  if (b.expected_arrival !== undefined && b.expected_arrival !== null && b.expected_arrival !== '' && !isDateString(b.expected_arrival)) {
    return { ok: false, error: 'Ongeldige verwachte aankomst' }
  }
  const supplierRef = optionalText(b.supplier_ref, 100)
  const notes = optionalText(b.notes, 2000)
  if (supplierRef === undefined || notes === undefined) return { ok: false, error: 'Ongeldige tekstvelden' }
  const addressId = b.shipping_address_id === undefined || b.shipping_address_id === null || b.shipping_address_id === '' ? null : b.shipping_address_id
  if (addressId !== null && !isPositiveInt(addressId)) return { ok: false, error: 'Ongeldig verzendadres' }
  const methods = b.shipping_methods === undefined || b.shipping_methods === null ? [] : b.shipping_methods
  if (!Array.isArray(methods) || !methods.every(m => (SHIPPING_METHODS as unknown[]).includes(m))) {
    return { ok: false, error: 'Ongeldige verzendwijze' }
  }
  if (!Array.isArray(b.lines) || b.lines.length > 500 || (!draft && b.lines.length === 0)) {
    return { ok: false, error: 'Een bestelling heeft minimaal één regel nodig' }
  }
  const lines: OrderLineInput[] = []
  for (const raw of b.lines) {
    const l = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const unassigned = l.product_id === null || l.product_id === undefined
    if (!unassigned && !isPositiveInt(l.product_id)) return { ok: false, error: 'Elke regel heeft een product nodig' }
    const quantity = draft && (l.quantity === null || l.quantity === undefined) ? 0 : l.quantity
    const quantityOk = draft ? isInt(quantity) && quantity >= 0 : isPositiveInt(quantity)
    if (!quantityOk || (quantity as number) > 1_000_000) return { ok: false, error: 'Elke regel heeft een aantal van minimaal 1 nodig' }
    const code = optionalText(l.supplier_code, 200)
    const description = optionalText(l.supplier_description, 500)
    if (code === undefined || description === undefined) return { ok: false, error: 'Ongeldige regelgegevens' }
    // Without a product the description is the only way to know later what was ordered
    if (!draft && unassigned && !code && !description) return { ok: false, error: 'Een regel zonder product heeft een omschrijving nodig' }
    lines.push({ product_id: unassigned ? null : (l.product_id as number), quantity: quantity as number, supplier_code: code, supplier_description: description, remember: l.remember === true })
  }
  return {
    ok: true,
    value: {
      supplier_id: b.supplier_id,
      order_date: b.order_date,
      supplier_ref: supplierRef,
      expected_arrival: isDateString(b.expected_arrival) ? b.expected_arrival : null,
      notes,
      shipping_address_id: addressId,
      // Always in the same order, whatever order they were ticked in
      shipping_methods: SHIPPING_METHODS.filter(m => methods.includes(m)),
      lines,
    },
  }
}
