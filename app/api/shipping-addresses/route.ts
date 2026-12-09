import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-guard'
import { getDb } from '@/lib/db'
import { isPositiveInt } from '@/lib/validate'
import { archiveShippingAddress, listShippingAddresses, saveShippingAddress, validateShippingAddress } from '@/lib/shipping'

export async function GET(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied
  return NextResponse.json(listShippingAddresses(getDb()))
}

export async function POST(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied
  const parsed = validateShippingAddress(await req.json())
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  return NextResponse.json({ id: saveShippingAddress(getDb(), parsed.value) }, { status: 201 })
}

export async function PUT(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied
  const body = await req.json()
  if (!isPositiveInt(body?.id)) return NextResponse.json({ error: 'id is verplicht' }, { status: 400 })
  const parsed = validateShippingAddress(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  return saveShippingAddress(getDb(), parsed.value, body.id)
    ? NextResponse.json({ success: true })
    : NextResponse.json({ error: 'Adres niet gevonden' }, { status: 404 })
}

export async function DELETE(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied
  const { id } = await req.json()
  if (!isPositiveInt(id)) return NextResponse.json({ error: 'id is verplicht' }, { status: 400 })
  return archiveShippingAddress(getDb(), id)
    ? NextResponse.json({ success: true })
    : NextResponse.json({ error: 'Adres niet gevonden' }, { status: 404 })
}
