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

describe('nginx forwarded headers', () => {
  it('forwards client XFF from a trusted edge without replacing it', () => {
    expect(conf).toContain('proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;');
    expect(conf).not.toMatch(
      /location \^~ \/api\/auth\/ \{[\s\S]*?proxy_set_header X-Forwarded-For \$remote_addr;/,
    );
  });

  it('prefers https from X-Forwarded-Proto when present', () => {
    expect(conf).toContain('if ($http_x_forwarded_proto = https)');
    expect(conf).toContain('proxy_set_header X-Forwarded-Proto $lk_fwd_proto;');
  });
});
