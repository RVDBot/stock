import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { initSchema } from '@/lib/db'
import { encryptStoredSecrets } from '@/lib/secrets'
import { decryptValue } from '@/lib/encrypt'

let db: Database.Database
const value = (key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string }).value

beforeEach(() => {
  db = new Database(':memory:')
  initSchema(db)
  db.prepare("INSERT INTO settings (key, value) VALUES ('smtp_password', 'bridge-pw'), ('claude_api_key', 'sk-ant-x'), ('woo_url', 'https://shop')").run()
})
afterEach(() => { delete process.env.ENCRYPTION_KEY })

describe('encryptStoredSecrets', () => {
  it('laat alles staan zonder ENCRYPTION_KEY', () => {
    expect(encryptStoredSecrets(db)).toBe(0)
    expect(value('smtp_password')).toBe('bridge-pw')
  })

  it('versleutelt platte geheimen eenmalig, en ze blijven leesbaar', () => {
    process.env.ENCRYPTION_KEY = 'test-key-1234567890'
    expect(encryptStoredSecrets(db)).toBe(2)
    expect(value('smtp_password')).toMatch(/^enc:/)
    expect(decryptValue(value('smtp_password'))).toBe('bridge-pw')
    expect(decryptValue(value('claude_api_key'))).toBe('sk-ant-x')
    expect(value('woo_url')).toBe('https://shop')
    expect(encryptStoredSecrets(db)).toBe(0)
  })
})
