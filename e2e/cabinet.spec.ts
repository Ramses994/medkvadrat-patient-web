import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, phone = '+7 900 000-00-00', code = '123456') {
  // After an in-app logout the login screen is already open — avoid goto('/') which
  // would quiet-refresh a cookie that the aborted logout may not have cleared yet.
  const loginVisible = await page
    .getByRole('heading', { name: 'Вход' })
    .isVisible()
    .catch(() => false);
  if (!loginVisible) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  }
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill(phone);
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  const codeField = page.getByRole('textbox', { name: 'Код' });
  await expect(codeField).toBeVisible();
  await codeField.fill(code);
  await page.getByRole('button', { name: 'Войти' }).click();
}

test('login shows upcoming appointments', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await expect(page.getByText('Петров Пётр Петрович')).toBeVisible();
  await expect(page.getByText('Вы записаны')).toBeVisible();
  await expect(page.getByText('13 октября 2026, 16:40')).toBeVisible();
});

test('phone screen offers MAX and E-mail; pilot delivery hint on code screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByText('Введите номер телефона из карточки клиники.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'MAX' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'E-mail' })).toBeVisible();
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(
    page.getByText('Тестовый режим: введите код, который выдал администратор пилота'),
  ).toBeVisible();
});

test('code screen: email delivery text', async ({ page }) => {
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-email', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByText('Код отправлен на e-mail из карточки')).toBeVisible();
});

test('code screen: max delivery text', async ({ page }) => {
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-max', ttl: 300, message: 'x', delivery: 'max' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByText('Код отправлен в MAX')).toBeVisible();
});

test('MAX delivery none shows hint and email fallback without code field', async ({ page }) => {
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-none', ttl: 300, message: 'x', delivery: 'none' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(
    page.getByText('Код не отправлен. Получите код на e-mail или привяжите номер в MAX.'),
  ).toBeVisible();
  await expect(page.getByLabel('Код')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Получить код на e-mail' })).toBeVisible();
});

test('MAX_NOT_LINKED shows message and email fallback uses channel email', async ({ page }) => {
  const channels: string[] = [];
  await page.route('**/api/auth/otp/request', async (route) => {
    const body = route.request().postDataJSON() as { channel?: string };
    channels.push(body.channel ?? '');
    if (body.channel === 'max') {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'MAX_NOT_LINKED',
          error_details: { code: 'MAX_NOT_LINKED', message: 'no' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-email-fb', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(
    page.getByText('Этот номер не привязан к MAX. Получите код на e-mail или привяжите номер в боте.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Получить код на e-mail' }).click();
  await expect(page.getByText('Код отправлен на e-mail из карточки')).toBeVisible();
  expect(channels).toEqual(['max', 'email']);
});

test('MAX_NOT_LINKED after prior max delivery clears code field', async ({ page }) => {
  let n = 0;
  await page.route('**/api/auth/otp/request', async (route) => {
    n += 1;
    if (n === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { request_id: 'req-max-ok', ttl: 300, message: 'x', delivery: 'max' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: 'MAX_NOT_LINKED',
        error_details: { code: 'MAX_NOT_LINKED', message: 'no' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(
    page.getByText('Этот номер не привязан к MAX. Получите код на e-mail или привяжите номер в боте.'),
  ).toBeVisible();
  await expect(page.getByLabel('Код')).toHaveCount(0);
});

test('MAX_UNAVAILABLE shows message and email fallback uses channel email', async ({ page }) => {
  const channels: string[] = [];
  await page.route('**/api/auth/otp/request', async (route) => {
    const body = route.request().postDataJSON() as { channel?: string };
    channels.push(body.channel ?? '');
    if (body.channel === 'max') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'MAX_UNAVAILABLE',
          error_details: { code: 'MAX_UNAVAILABLE', message: 'down' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-email-ua', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByText('MAX временно недоступен. Получите код на e-mail.')).toBeVisible();
  await page.getByRole('button', { name: 'Получить код на e-mail' }).click();
  await expect(page.getByText('Код отправлен на e-mail из карточки')).toBeVisible();
  expect(channels).toEqual(['max', 'email']);
});

test('code screen: unknown delivery keeps code field closed', async ({ page }) => {
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-x', ttl: 300, message: 'x', delivery: 'carrier-pigeon' },
      }),
    });
  });
  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
});

test('aborted single-profile select cookie is cleared when the next attempt fails after reload', async ({
  page,
}) => {
  let releaseSelect!: () => void;
  const selectGate = new Promise<void>((r) => {
    releaseSelect = r;
  });
  let releaseLogout!: () => void;
  const logoutGate = new Promise<void>((r) => {
    releaseLogout = r;
  });
  let requestN = 0;
  let verifyN = 0;
  let selectN = 0;
  let logoutN = 0;

  await page.route('**/api/auth/otp/request', async (route) => {
    requestN += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          request_id: requestN === 1 ? 'req-1' : 'req-2',
          ttl: 300,
          message: 'x',
          delivery: 'email',
        },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    verifyN += 1;
    if (verifyN === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            select_token: 'sel-1',
            patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: 'OTP_INVALID',
        error_details: { code: 'OTP_INVALID', message: 'no' },
      }),
    });
  });
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    selectN += 1;
    await selectGate;
    try {
      // Simulates Set-Cookie already applied while the aborted body was still in flight.
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Set-Cookie': 'lk_refresh=orphan-select; Path=/api/auth; HttpOnly; SameSite=Strict',
        },
        body: JSON.stringify({
          success: true,
          data: {
            access: 'orphan-access',
            access_expires_in: 900,
            session: 'orphan-sid',
          },
        }),
      });
    } catch {
      // Request may already be client-aborted.
    }
  });
  await page.route('**/api/auth/logout', async (route) => {
    logoutN += 1;
    await logoutGate;
    await route.fulfill({
      status: 204,
      headers: {
        'Set-Cookie': 'lk_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict',
      },
    });
  });
  await page.route('**/api/auth/refresh', async (route) => {
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: 'UNAUTHORIZED',
        error_details: { code: 'UNAUTHORIZED', message: 'no' },
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect.poll(() => selectN).toBe(1);

  // Abort in-flight select (Set-Cookie may already be in flight) and start discard-logout.
  await page.getByRole('radio', { name: 'MAX' }).click();
  await expect.poll(() => logoutN).toBeGreaterThan(0);
  // Allow the aborted select response to land its Set-Cookie if the browser still applies it.
  releaseSelect();
  // Deliver a real Max-Age=0 clear (not route.abort) so an orphan cookie cannot survive reload.
  releaseLogout();
  await expect
    .poll(async () => {
      const c = (await page.context().cookies()).find((x) => x.name === 'lk_refresh');
      return !c || c.value === '';
    })
    .toBeTruthy();

  await page.getByRole('radio', { name: 'E-mail' }).click();
  await expect(page.getByRole('button', { name: 'Получить код' })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Код').fill('999999');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  const refresh = (await page.context().cookies()).find((c) => c.name === 'lk_refresh');
  expect(!refresh || refresh.value === '').toBeTruthy();
});

test('select Set-Cookie with unread body then phone change clears session after reload', async ({
  page,
}) => {
  let releaseLogout!: () => void;
  const logoutGate = new Promise<void>((r) => {
    releaseLogout = r;
  });
  let logoutN = 0;
  let refreshWouldRestore = false;

  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-body', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          select_token: 'sel-body',
          patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
        },
      }),
    });
  });
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    // Set-Cookie applied; body is not usable JSON (parse failure after headers).
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=orphan-body; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: '{',
    });
  });
  await page.route('**/api/auth/logout', async (route) => {
    logoutN += 1;
    await logoutGate;
    await route.fulfill({
      status: 204,
      headers: {
        'Set-Cookie':
          'lk_refresh=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0',
      },
    });
  });
  await page.route('**/api/auth/refresh', async (route) => {
    const cookie = route.request().headers()['cookie'] || '';
    // Only an uncleared orphan cookie may restore; bare refresh must stay unauthorized.
    if (!refreshWouldRestore || !cookie.includes('lk_refresh=orphan-body')) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'UNAUTHORIZED',
          error_details: { code: 'UNAUTHORIZED', message: 'no' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=restored-body; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'restored-body-access',
          access_expires_in: 900,
          session: 'restored-body-sid',
        },
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();

  await expect.poll(() => logoutN).toBeGreaterThan(0);
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          !!localStorage.getItem('lk_login_pending') &&
          sessionStorage.getItem('lk_logout') === '1',
      ),
    )
    .toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  // Orphan cookie is present until Max-Age=0 is delivered.
  await expect
    .poll(async () => {
      const c = (await page.context().cookies()).find((x) => x.name === 'lk_refresh');
      return c?.value === 'orphan-body';
    })
    .toBeTruthy();

  // Phone change with incomplete-login flag must keep/resume clear (no live select).
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-01');
  releaseLogout();
  await expect
    .poll(async () => {
      const c = (await page.context().cookies()).find((x) => x.name === 'lk_refresh');
      return !c || c.value === '';
    })
    .toBeTruthy();

  refreshWouldRestore = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
});

test('logout HTTP 503 after incomplete select keeps flags and blocks restore on reload', async ({
  page,
}) => {
  let refreshWouldRestore = false;

  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-503', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          select_token: 'sel-503',
          patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
        },
      }),
    });
  });
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=orphan-503; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: '{',
    });
  });
  await page.route('**/api/auth/logout', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error_details: { code: 'INTERNAL', message: 'unavailable' },
      }),
    });
  });
  await page.route('**/api/auth/refresh', async (route) => {
    const cookie = route.request().headers()['cookie'] || '';
    if (!refreshWouldRestore || !cookie.includes('lk_refresh=orphan-503')) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'UNAUTHORIZED',
          error_details: { code: 'UNAUTHORIZED', message: 'no' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=restored-503; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'restored-503-access',
          access_expires_in: 900,
          session: 'restored-503-sid',
        },
      }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();

  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          !!localStorage.getItem('lk_login_pending') &&
          sessionStorage.getItem('lk_logout') === '1',
      ),
    )
    .toBeTruthy();
  await expect
    .poll(async () => {
      const c = (await page.context().cookies()).find((x) => x.name === 'lk_refresh');
      return c?.value === 'orphan-503';
    })
    .toBeTruthy();

  refreshWouldRestore = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          !!localStorage.getItem('lk_login_pending') ||
          sessionStorage.getItem('lk_logout') === '1',
      ),
    )
    .toBeTruthy();
});

test('old cookie clear during new selectPatient keeps new pending flag', async ({ page }) => {
  let releaseLogout!: () => void;
  const logoutGate = new Promise<void>((r) => {
    releaseLogout = r;
  });
  let logoutN = 0;
  let selectN = 0;

  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-epoch', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          select_token: 'sel-epoch',
          patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
        },
      }),
    });
  });
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    selectN += 1;
    if (selectN === 1) {
      // First select: cookie lands, body unusable → discard starts and waits on logout gate.
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Set-Cookie': 'lk_refresh=orphan-epoch; Path=/api/auth; HttpOnly; SameSite=Strict',
        },
        body: '{',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=fresh-epoch; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'access-epoch',
          access_expires_in: 900,
          session: 'sid-epoch',
        },
      }),
    });
  });
  await page.route('**/api/auth/logout', async (route) => {
    logoutN += 1;
    await logoutGate;
    await route.fulfill({
      status: 204,
      headers: {
        'Set-Cookie': 'lk_refresh=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0',
      },
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect.poll(() => logoutN).toBeGreaterThan(0);
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('lk_login_pending')))
    .toBeTruthy();

  // Second attempt while old clear is still gated (select waits on logout settle).
  await page.getByRole('radio', { name: 'MAX' }).click();
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await expect(page.getByRole('button', { name: 'Получить код' })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();
  // New select has marked pending for a new epoch but is still waiting on the gated clear.
  await expect
    .poll(async () => page.evaluate(() => !!localStorage.getItem('lk_login_pending')))
    .toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);

  // Old clear completes for the prior epoch — must not drop the new pending mark.
  releaseLogout();
  await expect.poll(() => selectN).toBeGreaterThan(1);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => page.evaluate(() => localStorage.getItem('lk_login_pending')))
    .toBeNull();
});

test('incomplete select JSON is not accepted and keeps incomplete-login flags', async ({ page }) => {
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-incomplete', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          select_token: 'sel-incomplete',
          patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
        },
      }),
    });
  });
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=incomplete-cookie; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        // Missing access_expires_in and session — must not enter cabinet.
        data: { access: 'incomplete-access' },
      }),
    });
  });
  await page.route('**/api/auth/logout', async (route) => {
    await route.fulfill({
      status: 204,
      headers: {
        'Set-Cookie': 'lk_refresh=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0',
      },
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();

  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  // Accept rejected incomplete JSON without clearing incomplete-login flags.
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          !!localStorage.getItem('lk_login_pending') &&
          sessionStorage.getItem('lk_logout') === '1',
      ),
    )
    .toBeTruthy();
});

test('shared login-pending blocks refresh in a new tab after incomplete select', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page1 = await context.newPage();
  let refreshHits = 0;
  let selectBroken = true;

  await context.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-tab', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await context.route('**/api/auth/otp/verify', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          select_token: 'sel-tab',
          patient_candidates: [{ patient_id: 1, label: 'Профиль 1' }],
        },
      }),
    });
  });
  await context.route('**/api/auth/otp/select-patient', async (route) => {
    if (selectBroken) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Set-Cookie': 'lk_refresh=orphan-tab; Path=/api/auth; HttpOnly; SameSite=Strict',
        },
        body: '{',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=ok-tab; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'access-tab',
          access_expires_in: 900,
          session: 'sid-tab',
        },
      }),
    });
  });
  await context.route('**/api/auth/logout', async (route) => {
    if (selectBroken) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error_details: { code: 'INTERNAL', message: 'unavailable' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 204,
      headers: {
        'Set-Cookie': 'lk_refresh=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0',
      },
    });
  });
  await context.route('**/api/auth/refresh', async (route) => {
    refreshHits += 1;
    if (selectBroken) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'UNAUTHORIZED',
          error_details: { code: 'UNAUTHORIZED', message: 'no' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=ok-tab; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'access-tab',
          access_expires_in: 900,
          session: 'sid-tab',
        },
      }),
    });
  });

  await page1.goto('/');
  await page1.getByLabel('Телефон').fill('');
  await page1.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page1.getByRole('radio', { name: 'E-mail' }).click();
  await page1.getByRole('button', { name: 'Получить код' }).click();
  await expect(page1.getByLabel('Код')).toBeVisible();
  await page1.getByLabel('Код').fill('123456');
  await page1.getByRole('button', { name: 'Войти' }).click();
  await expect
    .poll(async () => page1.evaluate(() => !!localStorage.getItem('lk_login_pending')))
    .toBeTruthy();
  await page1.close();

  const refreshBefore = refreshHits;
  const page2 = await context.newPage();
  await page2.goto('/');
  await expect(page2.getByRole('heading', { name: 'Вход' })).toBeVisible({ timeout: 15_000 });
  await expect(page2.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  await expect
    .poll(async () => page2.evaluate(() => !!localStorage.getItem('lk_login_pending')))
    .toBeTruthy();
  expect(refreshHits).toBe(refreshBefore);

  selectBroken = false;
  await page2.getByLabel('Телефон').fill('');
  await page2.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page2.getByRole('radio', { name: 'E-mail' }).click();
  await expect(page2.getByRole('button', { name: 'Получить код' })).toBeEnabled({ timeout: 20_000 });
  await page2.getByRole('button', { name: 'Получить код' }).click();
  await expect(page2.getByLabel('Код')).toBeVisible({ timeout: 20_000 });
  await page2.getByLabel('Код').fill('123456');
  await page2.getByRole('button', { name: 'Войти' }).click();
  await expect(page2.getByRole('heading', { name: 'Мои записи' })).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => page2.evaluate(() => localStorage.getItem('lk_login_pending')))
    .toBeNull();

  await page2.reload();
  await expect(page2.getByRole('heading', { name: 'Мои записи' })).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test('late verify logout network failure keeps logout flag and stays logged out after reload', async ({
  page,
}) => {
  let releaseFirstVerify!: () => void;
  const firstVerifyGate = new Promise<void>((r) => {
    releaseFirstVerify = r;
  });
  let logoutHits = 0;
  // After the late cookie is set, refresh would restore a session unless lk_logout blocks boot.
  let refreshWouldRestore = false;
  await page.route('**/api/auth/otp/request', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { request_id: 'req-net', ttl: 300, message: 'x', delivery: 'email' },
      }),
    });
  });
  await page.route('**/api/auth/otp/verify', async (route) => {
    await firstVerifyGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=late-net; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'late-net-access',
          access_expires_in: 900,
          session: 'late-net-sid',
        },
      }),
    });
  });
  await page.route('**/api/auth/logout', async (route) => {
    logoutHits += 1;
    await route.abort('failed');
  });
  await page.route('**/api/auth/refresh', async (route) => {
    if (!refreshWouldRestore) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: 'UNAUTHORIZED',
          error_details: { code: 'UNAUTHORIZED', message: 'no' },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=restored; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'restored-access',
          access_expires_in: 900,
          session: 'restored-sid',
        },
      }),
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('123456');
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.getByRole('radio', { name: 'MAX' }).click();
  releaseFirstVerify();
  await expect.poll(() => logoutHits).toBeGreaterThan(0);
  await expect
    .poll(async () => page.evaluate(() => sessionStorage.getItem('lk_logout')))
    .toBe('1');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
  refreshWouldRestore = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toHaveCount(0);
});

test('late stale verify and delayed cookie clear keep last successful session after reload', async ({
  page,
}) => {
  let releaseStaleVerify!: () => void;
  const staleVerifyGate = new Promise<void>((r) => {
    releaseStaleVerify = r;
  });
  let releaseStaleLogout!: () => void;
  const staleLogoutGate = new Promise<void>((r) => {
    releaseStaleLogout = r;
  });
  let requestN = 0;
  let verifyN = 0;
  let logoutN = 0;
  let staleVerifyDone = false;
  let staleLogoutDone = false;

  const profileByAccess: Record<string, { full_name: string; exam: string; doctor: string }> = {
    'access-stale': {
      full_name: 'Стейл Профиль',
      exam: 'Стейл осмотр',
      doctor: 'Стейл Врач',
    },
    'access-fresh': {
      full_name: 'Свежий Профиль',
      exam: 'Свежий осмотр',
      doctor: 'Свежий Врач',
    },
  };

  function cookieRefresh(header: string | undefined): string {
    const m = /(?:^|;\s*)lk_refresh=([^;]+)/.exec(header || '');
    return m?.[1] ? decodeURIComponent(m[1]) : '';
  }

  await page.route('**/api/auth/otp/request', async (route) => {
    requestN += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          request_id: requestN === 1 ? 'req-stale' : 'req-fresh',
          ttl: 300,
          message: 'x',
          delivery: 'email',
        },
      }),
    });
  });

  await page.route('**/api/auth/otp/verify', async (route) => {
    verifyN += 1;
    if (verifyN === 1) {
      await staleVerifyGate;
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: {
            'Set-Cookie': 'lk_refresh=refresh-stale; Path=/api/auth; HttpOnly; SameSite=Strict',
          },
          body: JSON.stringify({
            success: true,
            data: {
              access: 'access-stale',
              access_expires_in: 900,
              session: 'sid-stale',
            },
          }),
        });
      } catch {
        // Newer verify may have aborted this attempt before Set-Cookie could apply.
      }
      staleVerifyDone = true;
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'Set-Cookie': 'lk_refresh=refresh-fresh; Path=/api/auth; HttpOnly; SameSite=Strict',
      },
      body: JSON.stringify({
        success: true,
        data: {
          access: 'access-fresh',
          access_expires_in: 900,
          session: 'sid-fresh',
        },
      }),
    });
  });

  await page.route('**/api/auth/logout', async (route) => {
    logoutN += 1;
    await staleLogoutGate;
    try {
      // Client aborts this clear after acceptLoginSession; do not deliver Max-Age=0.
      await route.abort('failed');
    } catch {
      // Already finished by client abort.
    }
    staleLogoutDone = true;
  });

  await page.route('**/api/auth/refresh', async (route) => {
    const token = cookieRefresh(route.request().headers()['cookie']);
    if (token === 'refresh-fresh') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Set-Cookie': 'lk_refresh=refresh-fresh; Path=/api/auth; HttpOnly; SameSite=Strict',
        },
        body: JSON.stringify({
          success: true,
          data: {
            access: 'access-fresh',
            access_expires_in: 900,
            session: 'sid-fresh',
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: 'UNAUTHORIZED',
        error_details: { code: 'UNAUTHORIZED', message: 'no' },
      }),
    });
  });

  await page.route('**/api/me/**', async (route) => {
    const auth = route.request().headers()['authorization'] || '';
    const access = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const profile = profileByAccess[access] || profileByAccess['access-fresh'];
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/profile')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            patient_id: 1,
            full_name: profile.full_name,
            phone: '',
            email: '',
            birth_date: '1990-01-01',
          },
        }),
      });
      return;
    }
    if (path.includes('/appointments')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              planning_id: 1,
              starts_at: '2099-01-01 10:00',
              duration_min: 20,
              state: 'scheduled',
              is_waitlist: false,
              branch: { id: 1, name: 'Филиал', address: 'Адрес' },
              doctor: { id: 1, name: profile.doctor },
              exam_name: profile.exam,
              confirmation: 'confirmed',
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [] }),
    });
  });

  await page.goto('/');
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible();
  await page.getByLabel('Код').fill('111111');
  await page.getByRole('button', { name: 'Войти' }).click();

  // Invalidate the in-flight verify, then let it complete so discard-logout starts and is held.
  await page.getByRole('radio', { name: 'MAX' }).click();
  releaseStaleVerify();
  await expect.poll(() => staleVerifyDone).toBe(true);
  await expect.poll(() => logoutN).toBeGreaterThan(0);

  await page.getByRole('radio', { name: 'E-mail' }).click();
  // OTP waits up to logout settle timeout while the stale clear is held.
  await expect(page.getByRole('button', { name: 'Получить код' })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByLabel('Код')).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Код').fill('222222');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Свежий осмотр')).toBeVisible();
  await expect(page.getByText('Стейл осмотр')).toHaveCount(0);

  // Finish the delayed stale clear after the new session is already open.
  releaseStaleLogout();
  await expect.poll(() => staleLogoutDone).toBe(true);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await expect(page.getByText('Свежий осмотр')).toBeVisible();
  const refresh = (await page.context().cookies()).find((c) => c.name === 'lk_refresh');
  expect(refresh?.value).toBe('refresh-fresh');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Свежий осмотр')).toBeVisible();
  await expect(page.getByText('Стейл осмотр')).toHaveCount(0);
  await page.getByRole('button', { name: 'Профиль' }).click();
  await expect(page.getByText('Свежий Профиль')).toBeVisible();
  await expect(page.getByText('Стейл Профиль')).toHaveCount(0);
});

test('insecure context shows https screen and makes zero API requests', async ({ page }) => {
  let apiHits = 0;
  await page.route('**/api/**', async (route) => {
    apiHits += 1;
    await route.abort();
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      get: () => false,
    });
  });
  await page.goto('/');
  await expect(
    page.getByText(
      'Личный кабинет открывается только по защищённому адресу (https). Обратитесь в клинику.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Обновите браузер' })).toHaveCount(0);
  expect(apiHits).toBe(0);
});

test('profile shows API phone/email as-is and one logout button', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Профиль' }).click();
  await expect(page.getByText('15 мая 1990')).toBeVisible();
  await expect(page.getByText('+7 *** ***-00-00')).toBeVisible();
  await expect(page.getByText('i***@example.test')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выйти' })).toHaveCount(1);
});

test('login with profile choice', async ({ page }) => {
  let selectPatientHits = 0;
  await page.route('**/api/auth/otp/select-patient', async (route) => {
    selectPatientHits += 1;
    await route.continue();
  });
  await login(page, '+7 900 000-00-01', '123456');
  await expect(page.getByRole('heading', { name: 'Выберите профиль' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Профиль 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Профиль 2' })).toBeVisible();
  expect(selectPatientHits).toBe(0);
  await page.getByRole('button', { name: 'Профиль 1' }).click();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  expect(selectPatientHits).toBe(1);
});

test('F5 keeps the session', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Вход' })).toHaveCount(0);
});

test('expired access token refreshes quietly', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();

  let profileHits = 0;
  await page.route('**/api/me/profile', async (route) => {
    profileHits += 1;
    if (profileHits === 1) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error_details: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByRole('button', { name: 'Профиль' }).click();
  await expect(page.getByText('Иванов Иван Иванович')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Вход' })).toHaveCount(0);
  expect(profileHits).toBeGreaterThanOrEqual(2);
});

test('logout returns to login', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Выйти' }).first().click();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
});

test('browser storages stay empty after login', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  const storage = await page.evaluate(async () => {
    const ls = { ...localStorage };
    const ss = { ...sessionStorage };
    let idb = 0;
    if (indexedDB.databases) {
      idb = (await indexedDB.databases()).length;
    }
    return { ls, ss, idb };
  });
  expect(storage.ls).toEqual({});
  expect(storage.ss).toEqual({});
  expect(storage.idb).toBe(0);
});

test('long pilot code is accepted', async ({ page }) => {
  await login(page, '+7 900 000-00-00', 'PilotCode2026Demo');
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
});

test('width 360 has no horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  const scrolled = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth + 1;
  });
  expect(scrolled).toBe(false);
});

test('delayed refresh from session A is discarded after login B', async ({ page }) => {
  let releaseRefresh!: () => void;
  const refreshHeld = new Promise<void>((r) => {
    releaseRefresh = r;
  });
  let armHeldRefresh = false;
  const meTokens: string[] = [];

  await page.route('**/api/auth/refresh', async (route) => {
    if (armHeldRefresh) {
      armHeldRefresh = false;
      await refreshHeld;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Set-Cookie': 'lk_refresh=stale-A; Path=/api/auth; HttpOnly; SameSite=Strict',
        },
        body: JSON.stringify({
          success: true,
          data: { access: 'access-stale-A', access_expires_in: 900 },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/me/**', async (route) => {
    const auth = route.request().headers()['authorization'] || '';
    meTokens.push(auth);
    if (auth.includes('access-stale-A')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: route.request().url().includes('profile')
            ? {
                patient_id: 1,
                full_name: 'Пациент Сессия А',
                phone: '+79000000000',
                email: 'a@example.test',
              }
            : [
                {
                  planning_id: 1,
                  starts_at: '2099-01-01 10:00',
                  duration_min: 10,
                  state: 'scheduled',
                  is_waitlist: false,
                  branch: { id: 1, name: 'A', address: 'A' },
                  doctor: { id: 1, name: 'Доктор Сессия А' },
                  exam_name: 'A',
                  confirmation: 'confirmed',
                },
              ],
        }),
      });
      return;
    }
    await route.continue();
  });

  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();

  // First profile request → 401 so the client starts shared refresh (held).
  let profile401Done = false;
  await page.route('**/api/me/profile', async (route) => {
    if (!profile401Done) {
      profile401Done = true;
      armHeldRefresh = true;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error_details: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
        }),
      });
      return;
    }
    await route.fallback();
  });

  await page.getByRole('button', { name: 'Профиль' }).click();
  await page.waitForTimeout(400);

  await page.getByRole('button', { name: 'Выйти' }).first().click();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();

  await login(page, '+7 900 000-00-00', 'PilotCode2026Demo');
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await expect(page.getByText('Петров Пётр Петрович')).toBeVisible();

  releaseRefresh();
  await page.waitForTimeout(800);

  await expect(page.getByText('Доктор Сессия А')).toHaveCount(0);
  await expect(page.getByText('Пациент Сессия А')).toHaveCount(0);
  await expect(page.getByText('Петров Пётр Петрович')).toBeVisible();
  expect(meTokens.some((t) => t.includes('access-stale-A'))).toBe(false);
});

test('delayed profile from session A is discarded after login B', async ({ page }) => {
  let releaseProfile!: () => void;
  const profileHeld = new Promise<void>((r) => {
    releaseProfile = r;
  });
  let holdFirst = true;

  await page.route('**/api/me/profile', async (route) => {
    if (holdFirst) {
      holdFirst = false;
      await profileHeld;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            patient_id: 1,
            full_name: 'Пациент Сессия А',
            phone: '+79000000000',
            email: 'a@example.test',
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          patient_id: 900001,
          full_name: 'Иванов Иван Иванович',
          phone: '+79000000000',
          email: 'ivan@example.test',
          birth_date: '1990-05-15',
        },
      }),
    });
  });

  await login(page);
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await page.getByRole('button', { name: 'Профиль' }).click();
  // Profile A is held; leave and re-login as B.
  await page.getByRole('button', { name: 'Выйти' }).first().click();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
  await login(page, '+7 900 000-00-00', 'PilotCode2026Demo');
  await expect(page.getByRole('heading', { name: 'Мои записи' })).toBeVisible();
  await page.getByRole('button', { name: 'Профиль' }).click();
  await expect(page.getByText('Иванов Иван Иванович')).toBeVisible();

  releaseProfile();
  await page.waitForTimeout(800);
  await expect(page.getByText('Пациент Сессия А')).toHaveCount(0);
  await expect(page.getByText('Иванов Иван Иванович')).toBeVisible();
});

test('hanging logout clears patient data immediately and unlocks login after 5s', async ({
  page,
}) => {
  await page.route('**/api/auth/logout', async (route) => {
    await new Promise((r) => setTimeout(r, 15_000));
    await route.fulfill({ status: 204 });
  });

  await login(page);
  await expect(page.getByText('Петров Пётр Петрович')).toBeVisible();
  await page.getByRole('button', { name: 'Выйти' }).first().click();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible({ timeout: 2000 });
  await expect(page.getByText('Петров Пётр Петрович')).toHaveCount(0);

  await page.waitForTimeout(5100);
  await page.getByLabel('Телефон').fill('');
  await page.getByLabel('Телефон').fill('+7 900 000-00-00');
  await page.getByRole('radio', { name: 'E-mail' }).click();
  await page.getByRole('button', { name: 'Получить код' }).click();
  await expect(page.getByRole('textbox', { name: 'Код' })).toBeVisible();
});

test('quiet refresh 401 shows login', async ({ page }) => {
  await page.route('**/api/auth/refresh', async (route) => {
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error_details: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
      }),
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible();
});

for (const timezoneId of ['Asia/Vladivostok', 'Europe/London'] as const) {
  test(`В1: appointment wall time unchanged in ${timezoneId}`, async ({ browser }) => {
    const context = await browser.newContext({ timezoneId });
    const page = await context.newPage();
    await login(page);
    await expect(page.getByText('13 октября 2026, 16:40')).toBeVisible();
    await expect(page.getByText('2026-10-13')).toHaveCount(0);
    await context.close();
  });
}
