import { useState } from 'react';
import type { LabPanel, LabTest } from '../api/types';
import { formatAppointmentWhen } from '../ui/datetime';

function panelTests(panel: LabPanel): LabTest[] {
  return panel.tests ?? [];
}

function meterParts(tests: LabTest[]): { inRange: number; out: number; rest: number } {
  let out = 0;
  let inRange = 0;
  for (const test of tests) {
    if (test.in_range === false) out += 1;
    else if (test.in_range === true) inRange += 1;
  }
  return { inRange, out, rest: Math.max(0, tests.length - inRange - out) };
}

export function LabPanelList({ panels }: { panels: LabPanel[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <>
      {panels.map((panel, index) => {
        const key = `${index}-${panel.patdirec_id}`;
        const tests = panelTests(panel);
        const parts = meterParts(tests);
        const open = openKey === key;
        const title = panel.panel_name.trim() || 'Анализ';
        const summary =
          tests.length === 0
            ? 'Показателей нет'
            : parts.out > 0
              ? `${tests.length} показателей, ${parts.out} вне референса`
              : `${tests.length} показателей`;
        return (
          <article key={key} className="lab-card">
            <button
              type="button"
              className="lab-card-toggle"
              aria-expanded={open}
              onClick={() => setOpenKey(open ? null : key)}
            >
              <span className="lab-mark" aria-hidden="true">
                А
              </span>
              <span className="lab-card-copy">
                <strong>{title}</strong>
                <span className="muted">{summary}</span>
                {panel.ready_at ? <span className="muted">{formatAppointmentWhen(panel.ready_at)}</span> : null}
              </span>
              <span className="lab-meter" aria-hidden="true">
                {tests.length === 0 ? <span className="lab-meter-rest" /> : null}
                {parts.inRange > 0 ? <span className="lab-meter-in" style={{ flexGrow: parts.inRange }} /> : null}
                {parts.out > 0 ? <span className="lab-meter-out" style={{ flexGrow: parts.out }} /> : null}
                {parts.rest > 0 ? <span className="lab-meter-rest" style={{ flexGrow: parts.rest }} /> : null}
              </span>
            </button>
            {open ? (
              tests.length === 0 ? (
                <p className="muted">Показателей в панели нет.</p>
              ) : (
                <div className="lab-table-wrap">
                  <table className="lab-table">
                    <thead>
                      <tr>
                        <th>Показатель</th>
                        <th>Значение</th>
                        <th>Единицы</th>
                        <th>Референс</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tests.map((test) => (
                        <tr key={`${key}-${test.result_id}`} className={test.in_range === false ? 'lab-out' : undefined}>
                          <td>{test.name}</td>
                          <td>
                            {test.value}
                            {test.in_range === false ? ' · вне референса' : ''}
                          </td>
                          <td>{test.unit || '—'}</td>
                          <td>{test.norms || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}
          </article>
        );
      })}
    </>
  );
}
