/** Patient-facing texts by API error_details.code. Never show raw codes or messages. */
export function errorText(code: string | undefined, status?: number): string {
  switch (code) {
    case 'OTP_INVALID':
      return 'Неверный код';
    case 'OTP_EXPIRED':
    case 'OTP_ATTEMPTS_EXCEEDED':
      return 'Запросите новый код';
    case 'RATE_LIMITED':
      return 'Попробуйте позже';
    case 'PILOT_ONLY':
      return 'Личный кабинет пока открыт в тестовом режиме';
    case 'MAX_NOT_LINKED':
      return 'Этот номер не привязан к MAX. Получите код на e-mail или привяжите номер в боте.';
    case 'MAX_UNAVAILABLE':
      return 'MAX временно недоступен. Получите код на e-mail.';
    case 'EMAIL_MISSING':
      return 'В медицинской карте не указан e-mail. Выберите вход через MAX.';
    case 'EMAIL_UNAVAILABLE':
      return 'Не получилось отправить код на e-mail. Выберите вход через MAX или попробуйте позже.';
    case 'VALIDATION':
      return 'Проверьте введённые данные';
    case 'FORBIDDEN':
      return 'Доступ с этого адреса не разрешён. Откройте кабинет по адресу, который указала клиника.';
    default:
      break;
  }
  if (status !== undefined && (status === 0 || status >= 500)) {
    return 'Сервис временно недоступен';
  }
  if (status === 401 || code === 'UNAUTHORIZED') {
    return 'Сессия истекла. Войдите снова';
  }
  if (status === 403) {
    return 'Доступ с этого адреса не разрешён. Откройте кабинет по адресу, который указала клиника.';
  }
  return 'Сервис временно недоступен';
}

export function isRetryable(code: string | undefined, status?: number): boolean {
  if (status !== undefined && (status === 0 || status >= 500)) return true;
  return !code || code === 'INTERNAL';
}
