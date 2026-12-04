import { describe, expect, it } from 'vitest';
import { isStudyEscape, preventStudyContextMenu, publicStudyTitle } from './studyView';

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
