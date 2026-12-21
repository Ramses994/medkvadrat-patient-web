import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HolidayBanner } from './HolidayBanner';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('HolidayBanner', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sessionStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows greeting without наступающим and can hide', async () => {
    await act(async () => {
      root.render(<HolidayBanner enabled clinicPhone="+7 900 000-00-00" />);
    });
    expect(host.textContent).toContain('С Новым годом!');
    expect(host.textContent).not.toContain('наступающим');
    expect(host.textContent).toContain('Каширка');
    const hide = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Скрыть');
    await act(async () => {
      hide?.click();
    });
    expect(host.textContent).toContain('С Новым годом!');
    expect(host.textContent).toContain('График работы');
    expect(host.textContent).not.toContain('Каширка');
    const expand = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Развернуть');
    expect(expand).toBeTruthy();
    await act(async () => {
      expand?.click();
    });
    expect(host.textContent).toContain('Каширка');
  });

  it('renders nothing when disabled', async () => {
    await act(async () => {
      root.render(<HolidayBanner enabled={false} />);
    });
    expect(host.textContent).toBe('');
  });
});
