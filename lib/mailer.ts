import type Database from 'better-sqlite3'
import { decryptValue } from '@/lib/encrypt'

// Outgoing mail over SMTP. On the server that is the Proton Bridge container, reachable from
// the stock container on the Docker host: 172.17.0.1:1025 (same as cs-assistant).
export interface MailConfig {
  host: string
  port: number
  user: string
  password: string
  fromName: string
}

export const MAIL_DEFAULTS = { host: '172.17.0.1', port: 1025, fromName: 'Speed Rope Shop' }

export function getMailConfig(db: Database.Database): MailConfig | null {
  const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('smtp_host', 'smtp_port', 'smtp_user', 'smtp_password', 'mail_from_name')")
    .all() as { key: string; value: string }[]
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]))
  if (!s.smtp_user || !s.smtp_password) return null
  return {
    host: s.smtp_host || MAIL_DEFAULTS.host,
    port: parseInt(s.smtp_port || '', 10) || MAIL_DEFAULTS.port,
    user: s.smtp_user,
    password: decryptValue(s.smtp_password),
    fromName: s.mail_from_name || MAIL_DEFAULTS.fromName,
  }
}

async function transport(config: MailConfig) {
  const nodemailer = await import('nodemailer')
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.password },
    // The bridge uses a self-signed certificate and only listens inside the server
    tls: { rejectUnauthorized: false },
  })
}

export async function verifyMail(config: MailConfig): Promise<void> {
  await (await transport(config)).verify()
}

export async function sendMail(config: MailConfig, mail: { to: string; subject: string; html: string }): Promise<string> {
  const domain = config.user.split('@')[1] || 'speedropeshop.com'
  const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@${domain}>`
  await (await transport(config)).sendMail({
    from: { name: config.fromName, address: config.user },
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: htmlToText(mail.html),
    messageId,
  })
  return messageId
}

// Plain-text part for clients that don't show html; table cells become tab-separated columns
export function htmlToText(html: string): string {
  return html
    .replace(/<\/(td|th)>\s*/gi, '\t')
    .replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\t+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function isEmailAddress(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v)
}
