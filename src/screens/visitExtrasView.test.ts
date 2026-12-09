import { describe, expect, it } from 'vitest';
import type { VisitResult } from '../api/types';
import {
  formatServiceMoney,
  formatServiceQuantity,
  paymentBadgeClass,
  serviceLines,
  visitReferrals,
  visitServices,
} from './visitExtrasView';

function result(partial: Partial<VisitResult>): VisitResult {
  return {
    planning_id: 1,
    starts_at: '2026-06-01 10:00',
    arrived: true,
    has_protocol: true,
    ...partial,
  };
}

describe('visitExtrasView', () => {
  it('treats missing and empty arrays as no extras', () => {
    expect(visitServices(result({}))).toEqual([]);
    expect(visitReferrals(result({ services: [], referrals: [] }))).toEqual([]);
    expect(visitServices(result({ services: [{ fm_billdet_id: 1, fm_bill_id: 2, name: '  ', quantity: 1, payment_status: 'paid', is_paid: true, payment_label: 'Оплачено' }] }))).toEqual([]);
  });

  it('keeps paid and unpaid service lines', () => {
    const rows = visitServices(
      result({
        services: [
          {
            fm_billdet_id: 1,
            fm_bill_id: 2,
            name: 'Криодеструкция',
            quantity: 2,
            total_price: 2500,
            price_to_pay: 0,
            payment_status: 'paid',
            is_paid: true,
            payment_label: 'Оплачено',
          },
          {
            fm_billdet_id: 3,
            fm_bill_id: 2,
            name: 'Приём',
            quantity: 1,
            total_price: 3000,
            price_to_pay: 3000,
            payment_status: 'unpaid',
            is_paid: false,
            payment_label: 'Не оплачено',
          },
        ],
      }),
    );
    expect(rows).toHaveLength(2);
    expect(formatServiceQuantity(2)).toBe('× 2');
    expect(formatServiceQuantity(1)).toBe('');
    expect(formatServiceMoney(2500)).toMatch(/2/);
    expect(serviceLines(rows[0])).toContain('× 2');
    expect(serviceLines(rows[1]).some((line) => line.includes('к оплате'))).toBe(true);
    expect(paymentBadgeClass('unpaid')).toContain('warn');
  });

  it('keeps kopecks in service amounts', () => {
    const compact = (value: string | null) => (value || '').replace(/[\s\u00a0\u202f]/g, '');
    const formatted = compact(formatServiceMoney(1999.5));
    expect(formatted).toMatch(/1999[,.]50/);
    const lines = serviceLines({
      fm_billdet_id: 9,
      fm_bill_id: 2,
      name: 'Услуга',
      quantity: 1,
      total_price: 1999.5,
      price_to_pay: 99.05,
      payment_status: 'unpaid',
      is_paid: false,
      payment_label: 'Не оплачено',
    }).map((line) => compact(line));
    expect(lines.some((line) => /1999[,.]50/.test(line))).toBe(true);
    expect(lines.some((line) => line.includes('коплате') && /99[,.]05/.test(line))).toBe(true);
  });

  it('keeps referral text and drops blanks', () => {
    const rows = visitReferrals(
      result({
        referrals: [
          { patdirec_id: 7, text: 'ОАК', status_label: 'Создано', created_at: '2026-07-08 10:00:00' },
          { patdirec_id: 8, text: '   ', status_label: 'Создано' },
        ],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].patdirec_id).toBe(7);
  });
});
