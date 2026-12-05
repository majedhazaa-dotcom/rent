import { db } from '../db/database.js';

/**
 * Issues the next unique request number (REQ-0001...). Call inside a transaction, only on final save.
 * Never reuses numbers: skips any code already present in client_requests.
 */
export function generateNextRequestCode() {
  const seq = db.prepare('SELECT prefix, last_number FROM client_request_sequence WHERE id = 1').get() || { prefix: 'REQ', last_number: 0 };
  let next = Number(seq.last_number) || 0;
  let candidate;
  do {
    next += 1;
    candidate = `${seq.prefix || 'REQ'}-${String(next).padStart(4, '0')}`;
  } while (db.prepare('SELECT id FROM client_requests WHERE request_code = ?').get(candidate));
  db.prepare('UPDATE client_request_sequence SET last_number = ? WHERE id = 1').run(next);
  return candidate;
}

/** Default Villa staff for cooperating-office / external-broker requests (settings first, then name match). */
export function getDefaultExternalRequestStaffId() {
  const setting = db.prepare(`SELECT value FROM system_settings WHERE key = 'default_external_request_staff_id'`).get();
  const fromSetting = Number(setting?.value);
  if (fromSetting && db.prepare('SELECT id FROM our_staff WHERE id = ? AND is_active = 1').get(fromSetting)) {
    return fromSetting;
  }
  const byName = db.prepare(`SELECT id FROM our_staff WHERE is_active = 1 AND full_name LIKE '%جراح%' ORDER BY id LIMIT 1`).get();
  return byName ? byName.id : null;
}
