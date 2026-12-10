import { describe, expect, it } from 'vitest';
import { errorText, isRetryable } from './errors';

describe('errorText', () => {
  it('maps FORBIDDEN to an access-denied message, not service unavailable', () => {
    const text = errorText('FORBIDDEN', 403);
    expect(text).toContain('не разрешён');
    expect(text).not.toBe('Сервис временно недоступен');
  });

  it('maps bare 403 the same way when code is missing', () => {
    const text = errorText(undefined, 403);
    expect(text).toContain('не разрешён');
    expect(text).not.toBe('Сервис временно недоступен');
  });

  it('keeps generic unavailable for unknown 5xx and network errors', () => {
    expect(errorText(undefined, 503)).toBe('Сервис временно недоступен');
    expect(errorText('NETWORK', 0)).toBe('Сервис временно недоступен');
    expect(errorText('SOMETHING_NEW', 400)).toBe('Сервис временно недоступен');
  });

  it('does not echo raw codes or server phrases into the UI text', () => {
    const text = errorText('FORBIDDEN', 403);
    expect(text).not.toContain('FORBIDDEN');
    expect(text).not.toContain('Чужой Origin');
    expect(text).not.toMatch(/https?:\/\//i);
  });
});

describe('isRetryable', () => {
  it('does not treat FORBIDDEN as a retryable outage', () => {
    expect(isRetryable('FORBIDDEN', 403)).toBe(false);
  });
});
