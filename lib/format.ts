// Display-only formatting. Token amounts arrive as decimal strings and are never
// converted to floating point for presentation of on-chain balances.

const ZERO = BigInt(0);

function toAmount(raw: string): bigint {
  try {
    const value = BigInt(raw);
    return value < ZERO ? -value : value;
  } catch {
    return ZERO;
  }
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Formats base units (for example "150000000") as "15 USDC". */
export function formatToken(raw: string, decimals: number, code: string): string {
  const places = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : 0;
  const digits = toAmount(raw).toString().padStart(places + 1, '0');
  const whole = places === 0 ? digits : digits.slice(0, -places);
  const fraction = places === 0 ? '' : digits.slice(-places).replace(/0+$/, '');
  const shown = fraction.slice(0, 2);
  // Keep sub-cent balances visible instead of rounding them down to zero.
  if (whole === '0' && fraction && Number(shown) === 0) return `<0.01 ${code}`;
  return `${group(whole)}${shown ? `.${shown}` : ''} ${code}`;
}

/** Multiplies base units by a whole count without losing precision. */
export function scaleUnits(raw: string, factor: number): string {
  if (!Number.isInteger(factor) || factor < 0) return '0';
  return (toAmount(raw) * BigInt(factor)).toString();
}

export function isPositiveAmount(raw: string): boolean {
  return toAmount(raw) > ZERO;
}

/** Preview-only estimate for the (not yet deployed) create-circle form. */
export function formatPreview(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
