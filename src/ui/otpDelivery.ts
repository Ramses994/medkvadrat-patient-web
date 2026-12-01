/** Patient-facing OTP code hint from API `delivery` (А4 / LK-1m). */
export function otpCodeHint(delivery: string | undefined): string {
  if (delivery === 'max') return 'Код отправлен в MAX';
  if (delivery === 'email') return 'Код отправлен на e-mail из карточки';
  if (delivery === 'pilot') {
    return 'Тестовый режим: введите код, который выдал администратор пилота';
  }
  return 'Введите код';
}
