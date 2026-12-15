/** Patient-facing OTP code hint from API `delivery` (А4 / LK-1m / variant C). */
export function otpCodeHint(delivery: string | undefined): string {
  if (delivery === 'max') return 'Код отправлен в MAX';
  if (delivery === 'email') return 'Код отправлен на e-mail из карточки';
  if (delivery === 'pilot') {
    return 'Тестовый режим: введите код, который выдал администратор пилота';
  }
  if (delivery === 'none') {
    return 'Код не отправлен. Получите код на e-mail или привяжите номер в MAX.';
  }
  return 'Введите код';
}

/** Open the code field only after a confirmed delivery path. */
export function otpCodeFieldOpen(delivery: string | undefined): boolean {
  return delivery === 'email' || delivery === 'max' || delivery === 'pilot';
}

/** Show e-mail fallback control for MAX failure / no-delivery outcomes. */
export function showOtpEmailFallback(opts: {
  delivery?: string;
  errorCode?: string;
}): boolean {
  if (opts.delivery === 'none') return true;
  return opts.errorCode === 'MAX_NOT_LINKED' || opts.errorCode === 'MAX_UNAVAILABLE';
}
