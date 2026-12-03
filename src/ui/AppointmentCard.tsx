import type { Appointment } from '../api/types';
import { appointmentStateText, confirmationText } from '../api/states';
import { formatAppointmentWhen } from './datetime';

type Props = {
  item: Appointment;
  onOpen?: (item: Appointment) => void;
  cardRef?: (node: HTMLElement | null) => void;
};

export function AppointmentCard({ item, onOpen, cardRef }: Props) {
  const state = appointmentStateText(item.state);
  const confirmation = confirmationText(item.confirmation);
  const branch = item.branch
    ? [item.branch.name, item.branch.address].filter(Boolean).join(', ')
    : '';
  const clickable = typeof onOpen === 'function';

  return (
    <article
      ref={cardRef}
      className={clickable ? 'card card-clickable' : 'card'}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => onOpen(item) : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpen(item);
              }
            }
          : undefined
      }
    >
      <h3>{formatAppointmentWhen(item.starts_at)}</h3>
      {item.doctor?.name ? <div>{item.doctor.name}</div> : null}
      {item.exam_name ? <div className="muted">{item.exam_name}</div> : null}
      {branch ? <div className="muted">{branch}</div> : null}
      {state ? <span className="badge">{state}</span> : null}
      {confirmation ? <span className="badge warn">{confirmation}</span> : null}
      {clickable ? <div className="muted card-hint">Открыть результат приёма</div> : null}
    </article>
  );
}
