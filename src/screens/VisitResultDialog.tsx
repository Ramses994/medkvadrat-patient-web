import type { RefObject } from 'react';
import type { VisitResult } from '../api/types';
import { ModalLayer } from '../ui/ModalLayer';
import { formatAppointmentWhen } from '../ui/datetime';
import { protocolBlocks, protocolEmptyMessage } from './protocolView';
import { paymentBadgeClass, serviceLines, visitReferrals, visitServices } from './visitExtrasView';

type Props = {
  result: VisitResult | null;
  loading: boolean;
  error: string | null;
  closeRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  swipeProps?: Record<string, unknown>;
};

export function VisitResultDialog({ result, loading, error, closeRef, onClose, swipeProps }: Props) {
  const services = visitServices(result);
  const referrals = visitReferrals(result);
  return (
    <ModalLayer label="Результат приёма" onClose={onClose} closeRef={closeRef} swipeProps={swipeProps}>
      <div className="modal-sticky-header row-between">
        <h3 className="heading-flush">Результат приёма</h3>
        <button type="button" className="btn" ref={closeRef} onClick={onClose}>
          Закрыть
        </button>
      </div>
      <div className="modal-body stack">
        {loading ? <p className="muted">Загружаем…</p> : null}
        {error ? <p className="error-text">{error}</p> : null}
        {result ? (
          <>
            <div>{formatAppointmentWhen(result.starts_at)}</div>
            {result.doctor?.name ? <div>{result.doctor.name}</div> : null}
            {result.exam_name ? <div className="muted">{result.exam_name}</div> : null}
            {result.branch?.name ? <div className="muted">{result.branch.name}</div> : null}
            {result.protocol_label ? <span className="badge">{result.protocol_label}</span> : null}
            {protocolBlocks(result).length > 0 ? (
              protocolBlocks(result).map((block) => (
                <section key={block.title} className="stack">
                  <h4 className="heading-flush">{block.title}</h4>
                  <p className="visit-summary">{block.text}</p>
                </section>
              ))
            ) : (
              <p className="muted">{protocolEmptyMessage(result)}</p>
            )}
            {services.length > 0 ? (
              <section className="stack" aria-label="Услуги">
                <h4 className="heading-flush">Услуги</h4>
                <ul className="visit-extra-list">
                  {services.map((row) => {
                    const meta = serviceLines(row);
                    return (
                      <li key={row.fm_billdet_id} className="visit-extra-item">
                        <div className="row-between">
                          <strong>{row.name}</strong>
                          <span className={paymentBadgeClass(row.payment_status)}>
                            {row.payment_label || row.payment_status}
                          </span>
                        </div>
                        {meta.length > 0 ? (
                          <div className="visit-extra-meta">
                            {meta.map((part) => (
                              <span key={part}>{part}</span>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {referrals.length > 0 ? (
              <section className="stack" aria-label="Направления">
                <h4 className="heading-flush">Направления</h4>
                <ul className="visit-extra-list">
                  {referrals.map((row) => (
                    <li key={row.patdirec_id} className="visit-extra-item">
                      <div className="row-between">
                        <strong>{row.text}</strong>
                        <span className="badge">{row.status_label}</span>
                      </div>
                      <div className="visit-extra-meta">
                        {row.created_at ? <span>создано {row.created_at}</span> : null}
                        {row.ready_at ? <span>готово {row.ready_at}</span> : null}
                      </div>
                      {row.result_text ? <p className="visit-summary">{row.result_text}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </ModalLayer>
  );
}
