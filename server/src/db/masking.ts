/**
 * Mask account or card numbers so raw identifiers are never persisted or exposed.
 */
export function maskAccountNumber(raw: string | undefined | null): string {
  const value = (raw || '').trim();
  if (!value) return '****0000';

  // Already masked like ****4821
  if (/^\*{2,}[0-9A-Za-z]{2,4}$/.test(value)) {
    return value;
  }

  // Extract digits if account contains 4+ digits
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 4) {
    const last4 = digits.slice(-4);
    const labelMatch = value.match(/^[A-Za-z\s_-]+/);
    const prefix = labelMatch ? labelMatch[0].trim() : '';
    return prefix ? `${prefix} ****${last4}` : `****${last4}`;
  }

  // Plain label without account digits (e.g. "Checking", "Credit Card") — keep readable
  return value;
}

/**
 * Scrub long digit sequences (8-19 digits such as card/account numbers) from free-text descriptions.
 */
export function maskDigitsInText(text: string): string {
  return text.replace(/\b\d(?:[ -]?\d){7,18}\b/g, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 8) return match;
    return `****${digits.slice(-4)}`;
  });
}
