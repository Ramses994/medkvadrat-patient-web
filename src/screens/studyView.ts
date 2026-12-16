/** Safe on-screen category label. A raw attachment name never stays visible. */
export function publicStudyTitle(raw: string): string {
  const n = raw.toLowerCase();
  if (n.includes('холтер') || n.includes('holter')) return 'Холтер';
  if (n.includes('эхокг') || n.includes('эхо-кг')) return 'ЭхоКГ';
  if (n.includes('экг') || n.includes('ecg')) return 'ЭКГ';
  if (n.includes('кдл') || n.includes('лаб') || n.includes('анализ') || n.includes('пцр')) {
    return 'КДЛ (Результат исследования)';
  }
  if (n.includes('узи') || n.includes('ультраз')) return 'УЗИ';
  if (n.includes('маммо') || n.includes('ммг')) return 'Маммография';
  if (n.includes('флюор') || n.includes('рентген')) return 'Рентген';
  if (n.includes('мрт') || n.includes('mri')) return 'МРТ';
  if (n.includes('компьютерн') || /(^|[^а-яa-z])кт([^а-яa-z]|$)/i.test(n)) return 'КТ';
  if (n.includes('фгдс') || n.includes('эндоскоп') || n.includes('колоноскоп')) return 'Эндоскопия';
  if (n.includes('спиро')) return 'Спирометрия';
  const knownTitles = [
    'Обследование',
    'Холтер',
    'ЭхоКГ',
    'УЗИ',
    'Рентген',
    'КТ',
    'МРТ',
    'Эндоскопия',
    'Спирометрия',
    'Маммография',
    'ЭКГ',
    'КДЛ (Результат исследования)',
    'Лабораторное исследование',
  ];
  if (knownTitles.includes(raw)) {
    if (raw === 'Лабораторное исследование') return 'КДЛ (Результат исследования)';
    return raw;
  }
  return 'Обследование';
}

/** Card caption: prefer server description (may include · N), else safe title. */
export function publicStudyDescription(item: { description?: string; title: string }): string {
  const d = (item.description || '').trim();
  if (!d) return publicStudyTitle(item.title);
  const known = [
    'ЭКГ',
    'КДЛ (Результат исследования)',
    'УЗИ',
    'Рентген',
    'КТ',
    'МРТ',
    'Холтер',
    'ЭхоКГ',
    'Эндоскопия',
    'Спирометрия',
    'Маммография',
    'Обследование',
    // Legacy API phrases still accepted until clients refresh.
    'Электрокардиография',
    'Лабораторное исследование',
    'Ультразвуковое исследование',
    'Рентгенография',
    'Компьютерная томография',
    'Магнитно-резонансная томография',
    'Суточное мониторирование ЭКГ',
    'Эхокардиография',
    'Эндоскопическое исследование',
    'Медицинское обследование',
  ];
  const legacyMap: Record<string, string> = {
    Электрокардиография: 'ЭКГ',
    'Лабораторное исследование': 'КДЛ (Результат исследования)',
    'Ультразвуковое исследование': 'УЗИ',
    Рентгенография: 'Рентген',
    'Компьютерная томография': 'КТ',
    'Магнитно-резонансная томография': 'МРТ',
    'Суточное мониторирование ЭКГ': 'Холтер',
    Эхокардиография: 'ЭхоКГ',
    'Эндоскопическое исследование': 'Эндоскопия',
    'Медицинское обследование': 'Обследование',
  };
  // Keep server ordinal suffix; pass known API phrases through (mapped to EMR labels).
  const m = d.match(/^(.*?)( · \d+)$/);
  if (m) {
    const base = m[1];
    if (known.includes(base)) {
      return `${legacyMap[base] ?? base}${m[2]}`;
    }
    return `${publicStudyTitle(base)}${m[2]}`;
  }
  if (known.includes(d)) {
    return legacyMap[d] ?? d;
  }
  return publicStudyTitle(d);
}

export function publicStudyUnavailableHint(availability: string | null | undefined): string | null {
  if (availability === 'unavailable') {
    return 'Вложение сейчас недоступно';
  }
  return null;
}

/** True when API study_date carries a non-midnight clock (aligned with Go StudyDateHasClock). */
export function studyDateHasClock(studyDate: string): boolean {
  const full = studyDate.match(/^\d{4}-\d{2}-\d{2}(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!full || full[1] == null) return false;
  const hh = Number(full[1]);
  const mi = Number(full[2]);
  const ss = full[3] != null ? Number(full[3]) : 0;
  if (hh > 23 || mi > 59 || ss > 59) return false;
  return !(hh === 0 && mi === 0 && ss === 0);
}

/** Display study_date (date or date+time) or a neutral placeholder. Never invent a clock. */
export function publicStudyDateLabel(studyDate: string | null | undefined): string {
  if (!studyDate) return 'Дата не указана';
  const m = studyDate.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return 'Дата не указана';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isInteger(y) || y < 1800 || y > 2200 || !mo || mo < 1 || mo > 12 || !d || d < 1 || d > 31) {
    return 'Дата не указана';
  }
  // Reject impossible calendar days (e.g. 2024-02-30).
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return 'Дата не указана';
  }
  const dd = String(d).padStart(2, '0');
  const mm = String(mo).padStart(2, '0');
  const datePart = `${dd}.${mm}.${y}`;
  if (m[4] == null || m[5] == null) {
    return datePart;
  }
  const hh = Number(m[4]);
  const mi = Number(m[5]);
  const ss = m[6] != null ? Number(m[6]) : 0;
  if (hh > 23 || mi > 59 || ss > 59) {
    return 'Дата не указана';
  }
  // Midnight 00:00:00 → date only; first minute 00:01 keeps HH:MM (same as API).
  if (hh === 0 && mi === 0 && ss === 0) {
    return datePart;
  }
  return `${datePart} ${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

export function isStudyOpenDisabled(availability: string | null | undefined): boolean {
  return availability === 'unavailable';
}

/** User-facing open error: distinguish missing file vs temporary storage. */
export function publicStudyOpenError(err: { code?: string; status?: number } | null | undefined): string {
  const code = (err?.code || '').toUpperCase();
  const status = err?.status ?? 0;
  if (code === 'STUDY_UNAVAILABLE' || status === 503) {
    return 'Файл обследования временно недоступен. Попробуйте ещё раз позже.';
  }
  if (code === 'NOT_FOUND' || status === 404) {
    return 'Файл обследования не найден.';
  }
  return 'Файл обследования недоступен.';
}

export function preventStudyContextMenu(event: { preventDefault: () => void }): void {
  event.preventDefault();
}

export function isStudyEscape(key: string): boolean {
  return key === 'Escape';
}

/** Bytes for pdf.js. A copy stays intact after the worker takes ownership of `data`. */
export function pdfDocumentParams(data: Uint8Array): {
  data: Uint8Array;
  disableRange: true;
  disableStream: true;
  isEvalSupported: false;
} {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return {
    data: copy,
    disableRange: true,
    disableStream: true,
    isEvalSupported: false,
  };
}
