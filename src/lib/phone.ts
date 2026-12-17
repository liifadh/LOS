// src/lib/phone.ts

/**
 * Normalizes WhatsApp / phone numbers into standard Indonesian format (e.g. 6281234567890)
 * Handles input formats like:
 * - "+62 812-3456-789"
 * - "0812 3456 789"
 * - "628123456789"
 * - "(0812) 3456-7890"
 * - "8123456789"
 */
export function normalizeWhatsApp(raw: string | null | undefined): string {
  if (!raw) return '';
  
  // Strip all non-digit characters
  let digits = raw.replace(/\D/g, '');

  if (!digits) return '';

  // 1. If it starts with '08', replace '0' with '62' -> '628...'
  if (digits.startsWith('08')) {
    digits = '62' + digits.substring(1);
  }
  // 2. If it starts with '8', prepend '62' -> '628...'
  else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }
  // 3. If someone mistakenly typed '6208', fix to '628'
  else if (digits.startsWith('6208')) {
    digits = '62' + digits.substring(3);
  }
  // 4. If it starts with international prefix '0062'
  else if (digits.startsWith('0062')) {
    digits = digits.substring(2);
  }

  return digits;
}
