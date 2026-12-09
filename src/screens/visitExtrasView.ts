import type { VisitReferral, VisitResult, VisitService } from '../api/types';

export function visitServices(result: VisitResult | null | undefined): VisitService[] {
  if (!result || !Array.isArray(result.services)) return [];
  return result.services.filter((row) => row && String(row.name || '').trim() !== '');
}

export function visitReferrals(result: VisitResult | null | undefined): VisitReferral[] {
  if (!result || !Array.isArray(result.referrals)) return [];
  return result.referrals.filter((row) => row && String(row.text || '').trim() !== '');
}

export function formatServiceQuantity(quantity: number): string {
  if (!Number.isFinite(quantity) || quantity === 1) return '';
  return `× ${quantity}`;
}

export function formatServiceMoney(amount: number | undefined | null): string | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function paymentBadgeClass(status: string): string {
  switch (status) {
    case 'unpaid':
      return 'badge warn';
    case 'cancelled':
      return 'badge muted-badge';
    case 'paid':
    case 'free':
    case 'unknown':
      return 'badge';
    default:
      return 'badge';
  }
}

export function serviceLines(row: VisitService): string[] {
  const lines: string[] = [];
  const qty = formatServiceQuantity(row.quantity);
  if (qty) lines.push(qty);
  const total = formatServiceMoney(row.total_price);
  if (total) lines.push(total);
  if (row.payment_status === 'unpaid') {
    const due = formatServiceMoney(row.price_to_pay);
    if (due) lines.push(`к оплате ${due}`);
  }
  return lines;
}
