import { useState } from 'react';

const HIDE_KEY = 'lk_holiday_banner_hidden';

type Props = {
  enabled: boolean;
  clinicPhone?: string;
};

export function HolidayBanner({ enabled, clinicPhone = '' }: Props) {
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(HIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (!enabled || hidden) return null;
  return (
    <aside className="holiday-banner panel stack" aria-label="Праздничный график работы">
      <p className="holiday-greeting">С Новым годом! Желаем здоровья вам и вашим близким — команда «МедКвадрат» рядом.</p>
      <p className="muted">График работы клиник 31.12.2026 – 10.01.2027</p>
      <ul className="holiday-list">
        <li>
          <strong>Каширка</strong> (Каширское шоссе, д. 74, корп. 1): 31 декабря — 08:00–15:00; 1 января — выходной;
          2–10 января — 10:00–18:00.
        </li>
        <li>
          <strong>Ландышевая</strong> (ул. Ландышевая, д. 14, корп. 1): 31 декабря — 08:00–14:00; 1–2 января — выходные
          дни; 3–10 января — 10:00–18:00.
        </li>
        <li>
          <strong>Воротынская</strong> (ул. Воротынская, д. 4, каб. 7): 31 декабря — 08:00–15:00; 1 января — выходной;
          2–10 января — 10:00–18:00.
        </li>
      </ul>
      {clinicPhone ? (
        <p>
          Телефон для справок:{' '}
          <a href={`tel:${clinicPhone.replace(/[^\d+]/g, '')}`}>{clinicPhone}</a>
        </p>
      ) : (
        <p>Телефон для справок — в регистратуре клиники.</p>
      )}
      <button
        type="button"
        className="btn ghost"
        onClick={() => {
          try {
            sessionStorage.setItem(HIDE_KEY, '1');
          } catch {
            /* ignore */
          }
          setHidden(true);
        }}
      >
        Скрыть
      </button>
    </aside>
  );
}
