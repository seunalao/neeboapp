/** Accepts 0803..., 803..., 234803... or +234803... and returns E.164. Other countries need the + prefix. */
export function normalisePhone(input: string): string | null {
  const raw = input.replace(/[\s()-]/g, '');
  if (raw.startsWith('+')) return /^\+\d{8,15}$/.test(raw) ? raw : null;
  const digits = raw.replace(/\D/g, '');
  if (/^0[789][01]\d{8}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^[789][01]\d{8}$/.test(digits)) return `+234${digits}`;
  if (/^234[789][01]\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}

/** Shows a stored number (e.g. 2348031234567) the way people write it: +234 803 123 4567. */
export function formatPhone(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const digits = stored.replace(/\D/g, '');
  if (/^234\d{10}$/.test(digits)) return `+234 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  return `+${digits}`;
}
