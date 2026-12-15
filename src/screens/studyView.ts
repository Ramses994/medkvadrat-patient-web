/** Safe on-screen label. A raw attachment name never stays visible. */
export function publicStudyTitle(raw: string): string {
  const n = raw.toLowerCase();
  if (n.includes('экг') || n.includes('ecg')) return 'ЭКГ';
  if (n.includes('кдл') || n.includes('лаб') || n.includes('анализ')) {
    return 'Лабораторное исследование';
  }
  if (raw === 'Обследование') return raw;
  return 'Обследование';
}

/** Card caption: prefer server description, else safe title. */
export function publicStudyDescription(item: { description?: string; title: string }): string {
  const d = (item.description || '').trim();
  if (d) return publicStudyTitle(d);
  return publicStudyTitle(item.title);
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
