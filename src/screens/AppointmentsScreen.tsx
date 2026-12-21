import { useCallback, useEffect, useState } from 'react';
import { ApiError, getAppointments } from '../api/client';
import type { Appointment } from '../api/types';
import { isStaleSessionError } from '../session/sessionGate';
import { AppointmentCard } from '../ui/AppointmentCard';
import { ErrorBox } from '../ui/ErrorBox';
import { HolidayBanner } from '../ui/HolidayBanner';

type Props = {
  clinicPhone: string;
  seasonalNy?: boolean;
};

export function AppointmentsScreen({ clinicPhone, seasonalNy = false }: Props) {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [err, setErr] = useState<{ code?: string; status?: number } | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const rows = await getAppointments('upcoming');
      setItems(rows);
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
  if (!items) {
    return (
      <div className="stack">
        <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
        <p className="muted">Загружаем записи…</p>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="stack">
        <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
      <section className="panel empty stack">
        <h2 className="heading-flush">Предстоящих записей нет</h2>
        {clinicPhone ? (
          <p className="muted">
            По вопросам записи позвоните в клинику:{' '}
            <a href={`tel:${clinicPhone.replace(/[^\d+]/g, '')}`}>{clinicPhone}</a>
          </p>
        ) : (
          <p className="muted">По вопросам записи обратитесь в регистратуру.</p>
        )}
      </section>
      </div>
    );
  }

  return (
    <section className="stack">
      <HolidayBanner enabled={seasonalNy} clinicPhone={clinicPhone} />
      <h2 className="heading-flush">Мои записи</h2>
      {items.map((item) => (
        <AppointmentCard key={item.planning_id} item={item} />
      ))}
    </section>
  );
}
