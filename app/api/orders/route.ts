import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-guard'
import { getDb } from '@/lib/db'
import { isPositiveInt, isDateString } from '@/lib/validate'
import {
  listOrders, getOrder, getOrderStatus, getOrCreateDraft, createOrder, updateOrder, saveDraft,
  setOrderStatus, deleteOrder, validateOrderInput, isOrderStatus,
} from '@/lib/orders'

export async function GET(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const id = req.nextUrl.searchParams.get('id')
  if (id !== null) {
    const parsed = parseInt(id, 10)
    if (!isPositiveInt(parsed)) return NextResponse.json({ error: 'Ongeldig id' }, { status: 400 })
    const order = getOrder(getDb(), parsed)
    return order ? NextResponse.json(order) : NextResponse.json({ error: 'Bestelling niet gevonden' }, { status: 404 })
  }

  const supplierId = parseInt(req.nextUrl.searchParams.get('supplier_id') || '', 10)
  if (!isPositiveInt(supplierId)) {
    return NextResponse.json({ error: 'supplier_id is verplicht' }, { status: 400 })
  }
  const filter = req.nextUrl.searchParams.get('status') === 'open' ? 'open' : 'all'
  return NextResponse.json(listOrders(getDb(), supplierId, filter))
}

export async function POST(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const body = await req.json()

  // Open the supplier's draft, or start one: { draft: true, supplier_id, order_date }
  if (body?.draft === true) {
    if (!isPositiveInt(body.supplier_id) || !isDateString(body.order_date)) {
      return NextResponse.json({ error: 'supplier_id en order_date zijn verplicht' }, { status: 400 })
    }
    try {
      return NextResponse.json({ id: getOrCreateDraft(getDb(), body.supplier_id, body.order_date) })
    } catch {
      return NextResponse.json({ error: 'Onbekende leverancier' }, { status: 400 })
    }
  }

  const parsed = validateOrderInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const id = createOrder(getDb(), parsed.value)
    return NextResponse.json({ id }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Opslaan mislukt: onbekend product, leverancier of verzendadres' }, { status: 400 })
  }
}

export async function PUT(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const body = await req.json()
  if (!isPositiveInt(body?.id)) {
    return NextResponse.json({ error: 'id is verplicht' }, { status: 400 })
  }
  const db = getDb()
  const current = getOrderStatus(db, body.id)
  if (!current) return NextResponse.json({ error: 'Bestelling niet gevonden' }, { status: 404 })

  // Status-only update from the history list
  if (body.lines === undefined) {
    if (!isOrderStatus(body.status)) return NextResponse.json({ error: 'Ongeldige status' }, { status: 400 })
    if (current === 'draft') return NextResponse.json({ error: 'Plaats het concept eerst' }, { status: 409 })
    setOrderStatus(db, body.id, body.status)
    return NextResponse.json({ success: true })
  }

  // Draft: autosave (incomplete allowed), or place it with status 'ordered' (complete lines required)
  if (current === 'draft') {
    const place = body.status === 'ordered'
    const parsed = validateOrderInput(body, { draft: !place })
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    try {
      return saveDraft(db, body.id, parsed.value, place)
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: 'Dit concept is al geplaatst' }, { status: 409 })
    } catch {
      return NextResponse.json({ error: 'Opslaan mislukt: onbekend product, leverancier of verzendadres' }, { status: 400 })
    }
  }

  const parsed = validateOrderInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  try {
    return updateOrder(db, body.id, parsed.value)
      ? NextResponse.json({ success: true })
      : NextResponse.json({ error: 'Bestelling niet gevonden' }, { status: 404 })
  } catch {
    return NextResponse.json({ error: 'Opslaan mislukt: onbekend product, leverancier of verzendadres' }, { status: 400 })
  }
}

export async function DELETE(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const { id } = await req.json()
  if (!isPositiveInt(id)) {
    return NextResponse.json({ error: 'id is verplicht' }, { status: 400 })
  }
  return deleteOrder(getDb(), id)
    ? NextResponse.json({ success: true })
    : NextResponse.json({ error: 'Bestelling niet gevonden' }, { status: 404 })
}
