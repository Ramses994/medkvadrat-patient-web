import { useCallback, useEffect, useState } from 'react';
import { ApiError, getProfile } from '../api/client';
import type { Profile } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { formatBirthDate } from '../ui/datetime';
import { ErrorBox } from '../ui/ErrorBox';
import { HolidayBanner } from '../ui/HolidayBanner';

export function ProfileScreen({ seasonalNy = false, clinicPhone = '' }: { seasonalNy?: boolean; clinicPhone?: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setProfile(await getProfile());
    } catch (e) {
      if (isStaleSessionError(e)) return;
      const ae = e instanceof ApiError ? e : new ApiError('NETWORK', 0, true);
      setErr({ code: ae.code, status: ae.status });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (err) {
    return (
      <div className="stack">
        <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
        <ErrorBox code={err.code} status={err.status} onRetry={() => void load()} />
      </div>
    );
  }
  if (!profile) {
    return (
      <div className="stack">
        <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
        <p className="muted">Загружаем профиль…</p>
      </div>
    );
  }

  // Phone/email: show API values as-is (already masked after А5) — no local re-masking.
  const birth = profile.birth_date
    ? formatBirthDate(profile.birth_date)
    : profile.birth_year
      ? String(profile.birth_year)
      : '—';

  return (
    <div className="stack">
      <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
    <section className="panel stack">
      <h2 className="heading-flush">Профиль</h2>
      <div>
        <div className="muted">ФИО</div>
        <div>{profile.full_name}</div>
      </div>
      <div>
        <div className="muted">Дата рождения</div>
        <div>{birth}</div>
      </div>
      <div>
        <div className="muted">Телефон</div>
        <div>{profile.phone || '—'}</div>
      </div>
      <div>
        <div className="muted">E-mail</div>
        <div>{profile.email || '—'}</div>
      </div>
    </section>
    </div>
  );
}
