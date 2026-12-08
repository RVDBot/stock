import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth-guard'
import { getDb } from '@/lib/db'
import { getMailConfig, verifyMail } from '@/lib/mailer'

// Checks that the saved SMTP settings can log in, without sending anything
export async function POST(req: NextRequest) {
  const denied = requireAuth(req); if (denied) return denied

  const config = getMailConfig(getDb())
  if (!config) return NextResponse.json({ error: 'Vul eerst gebruiker en wachtwoord in' }, { status: 400 })
  try {
    await verifyMail(config)
    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: `Verbinding mislukt: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 })
  }
}
