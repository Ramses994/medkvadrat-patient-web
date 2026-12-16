import { describe, expect, it } from 'vitest';
import {
  isStudyEscape,
  isStudyOpenDisabled,
  pdfDocumentParams,
  preventStudyContextMenu,
  publicStudyDateLabel,
  publicStudyDescription,
  publicStudyOpenError,
  publicStudyTitle,
  publicStudyUnavailableHint,
} from './studyView';

describe('publicStudyTitle', () => {
  it('labels a KDL attachment in EMR style', () => {
    expect(publicStudyTitle('КДЛ (Результат исследования).pdf')).toBe('КДЛ (Результат исследования)');
  });

  it('keeps the fixed ECG and exam labels', () => {
    expect(publicStudyTitle('ЭКГ')).toBe('ЭКГ');
    expect(publicStudyTitle('Обследование')).toBe('Обследование');
  });
});

describe('publicStudyOpenError', () => {
  it('distinguishes missing file from temporary storage', () => {
    expect(publicStudyOpenError({ code: 'NOT_FOUND', status: 404 })).toContain('не найден');
    expect(publicStudyOpenError({ code: 'STUDY_UNAVAILABLE', status: 503 })).toContain('временно');
    expect(publicStudyOpenError({ status: 500 })).toContain('недоступен');
  });
});

describe('study card helpers', () => {
  it('formats date, date+time, or placeholder without inventing a clock', () => {
    expect(publicStudyDateLabel('2024-06-01')).toBe('01.06.2024');
    expect(publicStudyDateLabel('2024-06-01T14:30:00')).toBe('01.06.2024 14:30');
    expect(publicStudyDateLabel('2024-06-01T00:00:00')).toBe('01.06.2024');
    expect(publicStudyDateLabel('2024-06-01T00:01:00')).toBe('01.06.2024 00:01');
    expect(publicStudyDateLabel('2024-02-30')).toBe('Дата не указана');
    expect(publicStudyDateLabel('2024-06-01T24:00:00')).toBe('Дата не указана');
    expect(publicStudyDateLabel(null)).toBe('Дата не указана');
    expect(publicStudyDateLabel(undefined)).toBe('Дата не указана');
    expect(isStudyOpenDisabled('unavailable')).toBe(true);
    expect(isStudyOpenDisabled('available')).toBe(false);
    expect(isStudyOpenDisabled('unknown')).toBe(false);
  });

  it('prefers description over title for the card caption', () => {
    expect(publicStudyDescription({ description: 'ЭКГ', title: 'Обследование' })).toBe('ЭКГ');
    expect(publicStudyDescription({ description: 'Электрокардиография', title: 'Обследование' })).toBe(
      'ЭКГ',
    );
    expect(publicStudyDescription({ description: 'КДЛ (Результат исследования) · 2', title: 'КДЛ' })).toBe(
      'КДЛ (Результат исследования) · 2',
    );
    expect(publicStudyDescription({ title: 'Обследование' })).toBe('Обследование');
  });

  it('shows a visible unavailable hint for unavailable studies', () => {
    expect(publicStudyUnavailableHint('unavailable')).toBeTruthy();
    expect(publicStudyUnavailableHint('available')).toBeNull();
    expect(publicStudyUnavailableHint('unknown')).toBeNull();
  });
});

describe('study view guards', () => {
  it('blocks the context menu and treats Escape as close', () => {
    let prevented = false;
    preventStudyContextMenu({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
    expect(isStudyEscape('Escape')).toBe(true);
    expect(isStudyEscape('Enter')).toBe(false);
  });

  it('copies pdf bytes for the worker', () => {
    const src = new Uint8Array([1, 2, 3]);
    const params = pdfDocumentParams(src);
    expect(params.data).not.toBe(src);
    expect(Array.from(params.data)).toEqual([1, 2, 3]);
    expect(params.disableRange).toBe(true);
  });
});
