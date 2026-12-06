export const REMINDER_DAY_PRESETS = [60, 30, 21, 14, 10, 7, 3, 1];

const parseJson = (raw, fallback) => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || ''); } catch { return fallback; }
};

export function enrichGovTransaction(tx, { typeMap = new Map(), userMap = new Map(), todayStr = new Date().toISOString().slice(0, 10) } = {}) {
  const assignedIds = (parseJson(tx.assigned_user_ids, []) || []).map(Number).filter(Boolean);
  const reminderDays = (parseJson(tx.reminder_days, []) || []).map(Number).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => b - a);
  const attachments = parseJson(tx.attachments_json, []);

  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const expMs = tx.expiry_date ? new Date(`${String(tx.expiry_date).slice(0, 10)}T00:00:00Z`).getTime() : NaN;
  const daysRemaining = Number.isFinite(expMs) ? Math.round((expMs - todayMs) / 86400000) : null;

  const yellowDays = Number(tx.yellow_days) >= 0 ? Number(tx.yellow_days) : 30;
  const redDays = Number(tx.red_days) >= 0 ? Number(tx.red_days) : 7;

  let statusColor = 'green';
  let statusLabel = 'سارية';
  if (daysRemaining !== null) {
    if (daysRemaining < 0) {
      statusColor = 'dark_red';
      statusLabel = 'منتهية';
    } else if (daysRemaining <= redDays) {
      statusColor = 'red';
      statusLabel = 'عاجل — قرب الانتهاء';
    } else if (daysRemaining <= yellowDays) {
      statusColor = 'yellow';
      statusLabel = 'قريبة من الانتهاء';
    }
  }

  const triggeredReminders = daysRemaining === null
    ? []
    : reminderDays.filter((d) => daysRemaining <= d);
  const isReminding = daysRemaining !== null && (daysRemaining < 0 || triggeredReminders.length > 0);

  return {
    ...tx,
    type_name: (tx.type_id && typeMap.get(Number(tx.type_id))?.name) || tx.type_name || '',
    assigned_user_ids: assignedIds,
    assigned_names: assignedIds.map((id) => userMap.get(id)?.full_name || `#${id}`),
    supervisor_name: tx.supervisor_user_id ? (userMap.get(Number(tx.supervisor_user_id))?.full_name || '') : '',
    reminder_days: reminderDays,
    attachments_json: Array.isArray(attachments) ? attachments : [],
    yellow_days: yellowDays,
    red_days: redDays,
    days_remaining: daysRemaining,
    status_color: statusColor,
    status_label: statusLabel,
    triggered_reminders: triggeredReminders,
    is_reminding: isReminding,
  };
}
