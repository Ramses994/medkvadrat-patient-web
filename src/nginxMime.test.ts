import { describe, expect, it } from 'vitest';
import conf from '../nginx/nginx.conf.template?raw';

describe('nginx mjs mime', () => {
  it('serves pdf.js workers as JavaScript and keeps worker-src on self', () => {
    expect(conf).toContain('location ~* \\.mjs$');
    expect(conf).toContain('application/javascript mjs;');
    expect(conf).not.toContain('blob:');
    expect(conf).toContain("worker-src 'self'");
    expect(conf).toContain("connect-src 'self'");
  });
});
