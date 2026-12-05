import { describe, expect, it } from 'vitest';
import { isStudyEscape, pdfDocumentParams, preventStudyContextMenu, publicStudyTitle } from './studyView';

describe('publicStudyTitle', () => {
  it('labels a KDL attachment as a lab study', () => {
    expect(publicStudyTitle('КДЛ (Результат исследования).pdf')).toBe('Лабораторное исследование');
  });

  it('keeps the fixed ECG and exam labels', () => {
    expect(publicStudyTitle('ЭКГ')).toBe('ЭКГ');
    expect(publicStudyTitle('Обследование')).toBe('Обследование');
  });
});

describe('study viewer guards', () => {
  it('blocks the context menu and treats Escape as close', () => {
    let prevented = false;
    preventStudyContextMenu({
      preventDefault() {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);
    expect(isStudyEscape('Escape')).toBe(true);
    expect(isStudyEscape('Enter')).toBe(false);
  });
});

describe('pdfDocumentParams', () => {
  it('passes a byte copy and does not use a URL', () => {
    const original = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const params = pdfDocumentParams(original);
    expect(params.data).not.toBe(original);
    expect(Array.from(params.data)).toEqual(Array.from(original));
    expect(params).not.toHaveProperty('url');
    original[0] = 0;
    expect(params.data[0]).toBe(0x25);
  });
});
