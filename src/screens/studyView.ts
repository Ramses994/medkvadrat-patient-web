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
