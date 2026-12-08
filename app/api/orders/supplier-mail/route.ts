import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-guard'
import { getDb } from '@/lib/db'
import { log } from '@/lib/logger'
import { isPositiveInt } from '@/lib/validate'
import { getOrderStatus, saveDraft, validateOrderInput } from '@/lib/orders'
import { getMailConfig, isEmailAddress, sendMail, MAIL_DEFAULTS } from '@/lib/mailer'
import { buildSupplierMail } from '@/lib/supplier-mail'

// { action: 'preview', ...order }  → prefilled mail for the order as it is on screen
// { action: 'send', id, ...order, to, subject, html } → send the mail, then place the draft
export async function POST(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const body = await req.json()
  const db = getDb()

  if (body?.action === 'preview') {
    const parsed = validateOrderInput(body, { draft: true })
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const config = getMailConfig(db)
    const mail = buildSupplierMail(db, parsed.value.supplier_id, parsed.value.order_date, parsed.value.lines, config?.fromName || MAIL_DEFAULTS.fromName)
    if (!mail) return NextResponse.json({ error: 'Fabrikant niet gevonden' }, { status: 404 })
    return NextResponse.json({ ...mail, from: config ? `${config.fromName} <${config.user}>` : null })
  }

  if (body?.action !== 'send') return NextResponse.json({ error: 'Onbekende actie' }, { status: 400 })

  if (!isPositiveInt(body.id)) return NextResponse.json({ error: 'id is verplicht' }, { status: 400 })
  if (getOrderStatus(db, body.id) !== 'draft') return NextResponse.json({ error: 'Deze bestelling is al geplaatst' }, { status: 409 })
  const parsed = validateOrderInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!isEmailAddress(body.to)) return NextResponse.json({ error: 'Vul één geldig e-mailadres in bij Aan' }, { status: 400 })
  if (typeof body.subject !== 'string' || !body.subject.trim() || body.subject.length > 300) {
    return NextResponse.json({ error: 'Onderwerp is verplicht' }, { status: 400 })
  }
  if (typeof body.html !== 'string' || !body.html.trim() || body.html.length > 500_000) {
    return NextResponse.json({ error: 'De mail is leeg' }, { status: 400 })
  }
  const config = getMailConfig(db)
  if (!config) return NextResponse.json({ error: 'Mail is nog niet ingesteld. Vul de SMTP-gegevens in bij Instellingen.' }, { status: 400 })

  try {
    await sendMail(config, { to: body.to, subject: body.subject.trim(), html: body.html })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log('error', `Bestelmail #${body.id} naar ${body.to} mislukt: ${msg}`)
    return NextResponse.json({ error: `Versturen mislukt: ${msg}` }, { status: 502 })
  }
  log('info', `Bestelmail #${body.id} verstuurd naar ${body.to}: ${body.subject.trim()}`)

  try {
    if (!saveDraft(db, body.id, parsed.value, true)) throw new Error('niet meer een concept')
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log('error', `Bestelling #${body.id} na versturen niet geplaatst: ${msg}`)
    return NextResponse.json({ error: 'De mail is verstuurd, maar de bestelling kon niet worden geplaatst. Klik op "Bestelling plaatsen".', mailSent: true }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
