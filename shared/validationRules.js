export function sanitizePhoneInput(val = '') {
  return String(val).replace(/\D/g, '').slice(0, 8);
}

export function sanitizeWholeAmountInput(val = '') {
  return String(val).replace(/\D/g, '');
}

export function isValidKuwaitPhone(val) {
  return /^\d{8}$/.test(String(val || '').trim());
}

export function isValidName(val) {
  return String(val || '').trim().length >= 2;
}

export function isWholeKwdAmount(val) {
  if (val === undefined || val === null || val === '') return true;
  const str = String(val).trim();
  return /^\d+$/.test(str) && Number(str) >= 0;
}
