#!/usr/bin/env node
/**
 * Local / Playwright stub for patient-api (read-only cabinet).
 * Mirrors web session rules: sid survives refresh, REFRESH_RACE 10s, absolute+idle TTL.
 */
import http from 'node:http';

const PORT = Number(process.env.STUB_API_PORT || 8091);
const RACE_MS = 10_000;
const ABS_MS = 12 * 60 * 60 * 1000;
const IDLE_MS = 20 * 60 * 1000;

/** @type {Map<string, { phone: string, kind: 'A' | 'B' | 'multi' }>} */
const otp = new Map();
/** @type {Map<string, { access: string, sid: string, patient: 'A' | 'B', expiresAt: number, sessionExpiresAt: number, revokedAt: number | null }>} */
const refreshByToken = new Map();
/** @type {Map<string, 'A' | 'B'>} */
const accessPatient = new Map();
let accessSeq = 1;
let refreshSeq = 1;
let sidSeq = 1;
/** Test hook: delay refresh responses by this many ms (Ю3). */
let refreshDelayMs = 0;

const PROFILE_A = {
  patient_id: 900001,
  full_name: 'Иванов Иван Иванович',
  // Masked as API А5 would return — web must not re-mask.
  phone: '+7 *** ***-00-00',
  email: 'i***@example.test',
  birth_date: '1990-05-15',
};
const PROFILE_B = {
  patient_id: 900002,
  full_name: 'Иванова Мария Ивановна',
  phone: '+7 *** ***-00-01',
  email: 'm***@example.test',
  birth_date: '1992-08-20',
};
const APPTS_A = [
  {
    planning_id: 800001,
    starts_at: '2026-10-13 16:40',
    duration_min: 30,
    state: 'scheduled',
    is_waitlist: false,
    branch: { id: 10, name: 'Филиал Тестовый', address: 'г. Пример, ул. Примерная, 1' },
    doctor: { id: 20, name: 'Петров Пётр Петрович' },
    exam_name: 'Консультация терапевта',
    confirmation: 'confirmed',
  },
];
const APPTS_B = [
  {
    planning_id: 800002,
    starts_at: '2099-07-01 10:00',
    duration_min: 20,
    state: 'scheduled',
    is_waitlist: false,
    branch: { id: 10, name: 'Филиал Тестовый', address: 'г. Пример, ул. Примерная, 1' },
    doctor: { id: 22, name: 'Козлов Козьма Козьмич' },
    exam_name: 'Осмотр B',
    confirmation: 'confirmed',
  },
];
const VISITS = [
  {
    planning_id: 800010,
    starts_at: '2025-03-10 11:00',
    duration_min: 20,
    state: 'attended',
    is_waitlist: false,
    branch: { id: 10, name: 'Филиал Тестовый', address: 'г. Пример, ул. Примерная, 1' },
    doctor: { id: 21, name: 'Сидорова Анна Сергеевна' },
    exam_name: 'Осмотр',
    confirmation: null,
  },
];

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}
function ok(res, data) {
  json(res, 200, { success: true, data });
}
function fail(res, status, code, message) {
  json(res, status, { success: false, error: message, error_details: { code, message } });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function issueTokens(res, web, patient, sid, sessionExpiresAt) {
  const now = Date.now();
  const sexp = sessionExpiresAt ?? now + ABS_MS;
  const idleEnd = Math.min(now + IDLE_MS, sexp);
  const accessTTL = Math.max(1, Math.floor(Math.min(900, (sexp - now) / 1000)));
  const access = `access-${accessSeq++}-${patient}`;
  const refresh = `refresh-${refreshSeq++}`;
  const session = sid || `sid-${sidSeq++}`;
  refreshByToken.set(refresh, {
    access,
    sid: session,
    patient,
    expiresAt: idleEnd,
    sessionExpiresAt: sexp,
    revokedAt: null,
  });
  accessPatient.set(access, patient);
  if (web) {
    res.setHeader('Set-Cookie', `lk_refresh=${refresh}; Path=/api/auth; HttpOnly; SameSite=Strict`);
    return { access, access_expires_in: accessTTL, session };
  }
  return { access, refresh, access_expires_in: accessTTL, refresh_expires_in: 2592000 };
}

function isWeb(req) {
  return String(req.headers['x-lk-client'] || '').toLowerCase() === 'web';
}
function cookieRefresh(req) {
  const m = /(?:^|;\s*)lk_refresh=([^;]+)/.exec(req.headers.cookie || '');
  return m ? decodeURIComponent(m[1]) : '';
}
function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}
function phoneKind(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.endsWith('00000001')) return 'multi';
  if (digits.endsWith('00000002')) return 'B';
  return 'A';
}
function revokeSid(sid) {
  const now = Date.now();
  for (const meta of refreshByToken.values()) {
    if (meta.sid === sid && meta.revokedAt == null) meta.revokedAt = now;
  }
}
function sidHasLive(sid) {
  for (const meta of refreshByToken.values()) {
    if (meta.sid === sid && meta.revokedAt == null) return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const path = url.pathname;
  const method = req.method || 'GET';
  try {
    if (method === 'GET' && path === '/api/health') return ok(res, { status: 'ok' });

    if (method === 'POST' && path === '/api/stub/refresh-delay') {
      const body = await readBody(req);
      refreshDelayMs = Math.max(0, Number(body.ms) || 0);
      return ok(res, { refreshDelayMs });
    }

    if (method === 'GET' && path === '/api/stub/sid-live') {
      const sid = String(url.searchParams.get('sid') || '');
      return ok(res, { live: sid ? sidHasLive(sid) : false });
    }

    if (method === 'POST' && path === '/api/auth/otp/request') {
      const body = await readBody(req);
      const phone = String(body.phone || '');
      const id = `req-${otp.size + 1}`;
      otp.set(id, { phone, kind: phoneKind(phone) });
      return ok(res, {
        request_id: id,
        ttl: 300,
        message: 'Если номер зарегистрирован в клинике, код отправлен на e-mail из карточки',
        delivery: 'pilot',
      });
    }

    if (method === 'POST' && path === '/api/auth/otp/verify') {
      const body = await readBody(req);
      const row = otp.get(String(body.request_id || ''));
      const code = String(body.code || '');
      if (!row) return fail(res, 401, 'OTP_INVALID', 'Неверный код');
      if (code !== '123456' && code !== 'PilotCode2026Demo' && code !== 'CodeB') {
        return fail(res, 401, 'OTP_INVALID', 'Неверный код');
      }
      const web = isWeb(req);
      let patient = row.kind === 'B' ? 'B' : 'A';
      if (code === 'CodeB') patient = 'B';
      // Web always uses one-time select_token (including single profile). Mobile single-shot keeps tokens.
      if (web || row.kind === 'multi') {
        const selectToken = `sel-${body.request_id}`;
        otp.set(selectToken, {
          phone: row.phone,
          kind: 'select',
          requestId: body.request_id,
          patient,
        });
        const candidates =
          row.kind === 'multi'
            ? [
                { patient_id: PROFILE_A.patient_id, label: 'Профиль 1' },
                { patient_id: PROFILE_B.patient_id, label: 'Профиль 2' },
              ]
            : [
                {
                  patient_id: patient === 'B' ? PROFILE_B.patient_id : PROFILE_A.patient_id,
                  label: 'Профиль 1',
                },
              ];
        return ok(res, { select_token: selectToken, patient_candidates: candidates });
      }
      return ok(res, issueTokens(res, false, patient));
    }

    if (method === 'POST' && path === '/api/auth/otp/select-patient') {
      const body = await readBody(req);
      const selectToken = String(body.select_token || '');
      const proof = otp.get(selectToken);
      if (!proof || proof.kind !== 'select') return fail(res, 401, 'OTP_INVALID', 'Неверный код');
      otp.delete(selectToken);
      const web = isWeb(req);
      const prev = web ? cookieRefresh(req) : '';
      if (prev && refreshByToken.has(prev)) revokeSid(refreshByToken.get(prev).sid);
      const patient =
        Number(body.patient_id) === PROFILE_B.patient_id
          ? 'B'
          : Number(body.patient_id) === PROFILE_A.patient_id
            ? 'A'
            : proof.patient === 'B'
              ? 'B'
              : 'A';
      return ok(res, issueTokens(res, web, patient));
    }

    if (method === 'POST' && path === '/api/auth/refresh') {
      if (refreshDelayMs > 0) {
        await new Promise((r) => setTimeout(r, refreshDelayMs));
      }
      const web = isWeb(req);
      const body = await readBody(req);
      const token = web ? cookieRefresh(req) : String(body.refresh || '');
      const meta = token ? refreshByToken.get(token) : null;
      if (!token || !meta) {
        if (web) res.setHeader('Set-Cookie', 'lk_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict');
        return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      }
      const now = Date.now();
      if (meta.revokedAt != null) {
        if (now - meta.revokedAt < RACE_MS && sidHasLive(meta.sid)) {
          return fail(res, 409, 'REFRESH_RACE', 'Повторный refresh');
        }
        revokeSid(meta.sid);
        if (web) res.setHeader('Set-Cookie', 'lk_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict');
        return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      }
      if (now > meta.expiresAt || now >= meta.sessionExpiresAt) {
        revokeSid(meta.sid);
        if (web) res.setHeader('Set-Cookie', 'lk_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict');
        return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      }
      const expected = String(body.session || '');
      if (expected && expected !== meta.sid) {
        return fail(res, 409, 'SESSION_CHANGED', 'Сессия изменилась');
      }
      meta.revokedAt = now;
      return ok(res, issueTokens(res, web, meta.patient, meta.sid, meta.sessionExpiresAt));
    }

    if (method === 'GET' && path === '/api/auth/cards') {
      const token = bearer(req);
      if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      return ok(res, [
        { patient_id: PROFILE_A.patient_id, label: 'Профиль 1' },
        { patient_id: PROFILE_B.patient_id, label: 'Профиль 2' },
      ]);
    }

    if (method === 'POST' && path === '/api/auth/switch-card') {
      const token = bearer(req);
      if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      const prev = cookieRefresh(req);
      const meta = prev ? refreshByToken.get(prev) : null;
      if (!meta || meta.revokedAt != null) return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      const body = await readBody(req);
      const next = Number(body.patient_id) === PROFILE_B.patient_id ? 'B' : 'A';
      meta.revokedAt = Date.now();
      return ok(res, issueTokens(res, true, next, meta.sid, meta.sessionExpiresAt));
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      const web = isWeb(req);
      const body = await readBody(req);
      const token = web ? cookieRefresh(req) : String(body.refresh || '');
      const expected = String(body.session || '');
      let clear = true;
      if (token && refreshByToken.has(token)) {
        const meta = refreshByToken.get(token);
        if (expected && expected !== meta.sid) clear = false;
        else revokeSid(meta.sid);
      } else if (expected) {
        // Body session id alone must revoke the whole sid (cookie may already be gone).
        revokeSid(expected);
      }
      if (web && clear) {
        res.setHeader('Set-Cookie', 'lk_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict');
      }
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (path === '/api/calendar') {
      const token = bearer(req);
      if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.searchParams.get('patient_id')) return fail(res, 403, 'FORBIDDEN', 'Forbidden');
      if (url.searchParams.get('date')) {
        return ok(res, {
          date: url.searchParams.get('date'),
          appointments: [],
          visits: [],
          analyses: [],
          studies: [],
        });
      }
      const label = accessPatient.get(token) || 'A';
      if (label === 'B') {
        return ok(res, [{ date: '2026-10-13', types: ['visit'], count: 1 }]);
      }
      return ok(res, []);
    }

    if (path.startsWith('/api/me/')) {
      const token = bearer(req);
      if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      if (token === 'access-expired' || token.endsWith('-expired')) {
        return fail(res, 401, 'UNAUTHORIZED', 'Unauthorized');
      }
      const label = accessPatient.get(token) || 'A';
      if (method === 'GET' && path === '/api/me/profile') return ok(res, label === 'B' ? PROFILE_B : PROFILE_A);
      if (method === 'GET' && path === '/api/me/cards') {
        return ok(res, [
          { patient_id: PROFILE_A.patient_id, label: 'Профиль 1' },
          { patient_id: PROFILE_B.patient_id, label: 'Профиль 2' },
        ]);
      }
      if (method === 'GET' && path === '/api/me/appointments') return ok(res, label === 'B' ? APPTS_B : APPTS_A);
      if (method === 'GET' && path === '/api/me/visits') {
        if (label === 'B') {
          return ok(res, {
            items: [
              {
                planning_id: 0,
                motconsu_id: 900501,
                starts_at: '2026-10-13 10:00',
                duration_min: 0,
                state: 'attended',
                is_waitlist: false,
                doctor: { id: 21, name: 'Сидорова Анна Сергеевна' },
                exam_name: 'Осмотр',
                confirmation: null,
              },
            ],
            available_years: [2026],
          });
        }
        return ok(res, { items: VISITS, available_years: [2026, 2025] });
      }
      if (method === 'GET' && path === '/api/me/charts/900501/result') {
        return ok(res, {
          planning_id: 0,
          motconsu_id: 900501,
          starts_at: '2026-10-13 10:00',
          arrived: true,
          has_protocol: true,
          protocol_label: 'Приём завершён',
          sections: [{ key: 'exam', title: 'Осмотр', text: 'Осмотр выполнен' }],
          services: [],
          referrals: [],
        });
      }
      if (method === 'GET' && path === '/api/me/studies') {
        return ok(res, { items: [], available_years: [] });
      }
      if (method === 'GET' && path === '/api/me/lab-panels') {
        return ok(res, { items: [], available_years: [] });
      }
      if (method === 'GET' && path === '/api/me/visits/800010/result') {
        return ok(res, {
          planning_id: 800010,
          starts_at: '2025-03-10 11:00',
          arrived: true,
          has_protocol: true,
          protocol_label: 'Приём завершён',
          sections: [
            { key: 'complaints', title: 'Жалобы', text: 'Нет' },
            { key: 'recommendations', title: 'Рекомендации', text: 'Наблюдение' },
          ],
          services: [
            {
              fm_billdet_id: 1,
              fm_bill_id: 10,
              name: 'Приём врача',
              quantity: 1,
              total_price: 2500,
              price_to_pay: 0,
              payment_status: 'paid',
              is_paid: true,
              payment_label: 'Оплачено',
            },
          ],
          referrals: [
            {
              patdirec_id: 77,
              text: 'ОАК',
              status_label: 'Создано',
              created_at: '2025-03-10 11:05:00',
            },
          ],
        });
      }
      return fail(res, 404, 'NOT_FOUND', 'Not found');
    }

    fail(res, 404, 'NOT_FOUND', 'Not found');
  } catch {
    fail(res, 400, 'VALIDATION', 'Невалидный JSON');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`stub-api on http://127.0.0.1:${PORT}\n`);
});
