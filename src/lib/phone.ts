export function normalizeRwandanPhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const national = digits.startsWith("250") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
  return /^7\d{8}$/.test(national) ? `+250${national}` : null;
}