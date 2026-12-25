/**
 * Currency formatting helper shared across SAF Rent a Car ERP modules.
 */
export function formatCurrency(
  value: number,
  currency: string = 'EUR',
  locale?: string
): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const resolvedLocale =
    locale || (currency === 'BRL' ? 'pt-BR' : 'pt-PT');
  try {
    return new Intl.NumberFormat(resolvedLocale, {
      style: 'currency',
      currency: currency || 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safeVal);
  } catch {
    const symbol = currency === 'BRL' ? 'R$' : '€';
    return `${safeVal.toFixed(2)} ${symbol}`;
  }
}
