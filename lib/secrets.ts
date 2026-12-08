import type Database from 'better-sqlite3'
import { encryptValue, isEncryptionEnabled } from '@/lib/encrypt'

// Settings stored encrypted when ENCRYPTION_KEY is set
export const SECRET_SETTING_KEYS = ['woo_consumer_secret', 'claude_api_key', 'smtp_password']

// Secrets saved before ENCRYPTION_KEY existed are plaintext; encrypt them once the key is there.
// decryptValue reads both forms, so this is safe to run on every start.
export function encryptStoredSecrets(db: Database.Database): number {
  if (!isEncryptionEnabled()) return 0
  const rows = db.prepare(`SELECT key, value FROM settings WHERE key IN (${SECRET_SETTING_KEYS.map(() => '?').join(', ')})`)
    .all(...SECRET_SETTING_KEYS) as { key: string; value: string }[]
  const update = db.prepare('UPDATE settings SET value = ? WHERE key = ?')
  let count = 0
  db.transaction(() => {
    for (const r of rows) {
      if (!r.value || r.value.startsWith('enc:')) continue
      update.run(encryptValue(r.value), r.key)
      count++
    }
  })()
  return count
}
