import { describe, expect, it } from 'vitest';
import { otpCodeFieldOpen, otpCodeHint, showOtpEmailFallback } from './otpDelivery';

describe('otpCodeHint', () => {
  it('uses MAX wording for max delivery', () => {
    expect(otpCodeHint('max')).toBe('Код отправлен в MAX');
  });

  it('uses email wording for email delivery', () => {
    expect(otpCodeHint('email')).toBe('Код отправлен на e-mail из карточки');
  });

  it('uses pilot wording for pilot delivery', () => {
    expect(otpCodeHint('pilot')).toBe(
      'Тестовый режим: введите код, который выдал администратор пилота',
    );
  });

  it('uses none wording when MAX did not deliver', () => {
    expect(otpCodeHint('none')).toBe(
      'Код не отправлен. Получите код на e-mail или привяжите номер в MAX.',
    );
  });

  it('falls back to neutral text for unknown delivery', () => {
    expect(otpCodeHint(undefined)).toBe('Введите код');
    expect(otpCodeHint('sms')).toBe('Введите код');
  });
});

describe('showOtpEmailFallback', () => {
  it('shows for MAX_NOT_LINKED and MAX_UNAVAILABLE', () => {
    expect(showOtpEmailFallback({ errorCode: 'MAX_NOT_LINKED' })).toBe(true);
    expect(showOtpEmailFallback({ errorCode: 'MAX_UNAVAILABLE' })).toBe(true);
  });

  it('shows for delivery none', () => {
    expect(showOtpEmailFallback({ delivery: 'none' })).toBe(true);
  });

  it('hides for successful max/email/pilot', () => {
    expect(showOtpEmailFallback({ delivery: 'max' })).toBe(false);
    expect(showOtpEmailFallback({ delivery: 'email' })).toBe(false);
    expect(showOtpEmailFallback({ delivery: 'pilot' })).toBe(false);
  });
});

describe('otpCodeFieldOpen', () => {
  it('opens only for confirmed deliveries', () => {
    expect(otpCodeFieldOpen('email')).toBe(true);
    expect(otpCodeFieldOpen('max')).toBe(true);
    expect(otpCodeFieldOpen('pilot')).toBe(true);
  });

  it('stays closed for none and unknown', () => {
    expect(otpCodeFieldOpen('none')).toBe(false);
    expect(otpCodeFieldOpen(undefined)).toBe(false);
    expect(otpCodeFieldOpen('sms')).toBe(false);
  });
});
