/** Safe on-screen category label. A raw attachment name never stays visible. */
export function publicStudyTitle(raw: string): string {
  const n = raw.toLowerCase();
  if (n.includes('холтер') || n.includes('holter')) return 'Холтер';
  if (n.includes('эхокг') || n.includes('эхо-кг')) return 'ЭхоКГ';
  if (n.includes('экг') || n.includes('ecg')) return 'ЭКГ';
  if (n.includes('кдл') || n.includes('лаб') || n.includes('анализ') || n.includes('пцр')) {
    return 'Лабораторное исследование';
  }
  if (n.includes('узи') || n.includes('ультраз')) return 'УЗИ';
  if (n.includes('маммо') || n.includes('ммг')) return 'Маммография';
  if (n.includes('флюор') || n.includes('рентген')) return 'Рентген';
  if (n.includes('мрт') || n.includes('mri')) return 'МРТ';
  if (n.includes('компьютерн') || /(^|[^а-яa-z])кт([^а-яa-z]|$)/i.test(n)) return 'КТ';
  if (n.includes('фгдс') || n.includes('эндоскоп') || n.includes('колоноскоп')) return 'Эндоскопия';
  if (n.includes('спиро')) return 'Спирометрия';
  if (raw === 'Обследование' || raw === 'Холтер' || raw === 'ЭхоКГ' || raw === 'УЗИ' || raw === 'Рентген' || raw === 'КТ' || raw === 'МРТ' || raw === 'Эндоскопия' || raw === 'Спирометрия' || raw === 'Маммография' || raw === 'ЭКГ' || raw === 'Лабораторное исследование') {
    return raw;
  }
  return 'Обследование';
}

/** Card caption: prefer server description (may include · N), else safe title. */
export function publicStudyDescription(item: { description?: string; title: string }): string {
  const d = (item.description || '').trim();
  if (!d) return publicStudyTitle(item.title);
  const known = [
    'Электрокардиография',
    'Лабораторное исследование',
    'Ультразвуковое исследование',
    'Рентгенография',
    'Компьютерная томография',
    'Магнитно-резонансная томография',
    'Суточное мониторирование ЭКГ',
    'Эхокардиография',
    'Эндоскопическое исследование',
    'Спирометрия',
    'Маммография',
    'Медицинское обследование',
  ];
  // Keep server ordinal suffix; pass known API phrases through unchanged.
  const m = d.match(/^(.*?)( · \d+)$/);
  if (m) {
    if (known.includes(m[1])) return d;
    return `${publicStudyTitle(m[1])}${m[2]}`;
  }
  if (known.includes(d)) return d;
  return publicStudyTitle(d);
}

export function publicStudyUnavailableHint(availability: string | null | undefined): string | null {
  if (availability === 'unavailable') {
    return 'Вложение сейчас недоступно';
  }
  return null;
}

/** Display study_date or a neutral placeholder. */
export function publicStudyDateLabel(studyDate: string | null | undefined): string {
  if (!studyDate || !/^\d{4}-\d{2}-\d{2}$/.test(studyDate)) {
    return 'Дата не указана';
  }
  const [y, m, d] = studyDate.split('-').map(Number);
  if (!y || !m || !d) return 'Дата не указана';
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return `${dd}.${mm}.${y}`;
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
