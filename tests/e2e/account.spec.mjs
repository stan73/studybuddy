/**
 * Strategie-Review 2026-12 — Konto und Kinder im echten Browser (Dev-Branch).
 *
 * Pfad 1 (Migration 007): Elternteil legt zwei Kinder an; die zweite, gleiche PIN wird
 *   abgelehnt und das Kind NICHT angelegt (kein Kind ohne PIN); mit eigener PIN klappt es.
 *   Das Kind meldet sich auf der Landingpage mit Eltern-E-Mail + PIN an und landet in
 *   der App — die PIN liegt danach nicht im Browser-Speicher.
 * Pfad 2 (Migration 008): „Konto endgültig löschen“ mit Eingabe LÖSCHEN entfernt Profil,
 *   Kinder und Auth-Konto; die App kehrt zur Startseite zurück.
 */
import { expect, test } from '@playwright/test';
import {
  HAS_ENV,
  apiSignUp,
  armOverlayHandler,
  cleanup as cleanupAccounts,
  loginViaUi,
  openPool,
} from './helpers.mjs';

let pool;
test.beforeAll(() => {
  if (HAS_ENV) pool = openPool();
});
test.afterAll(async () => {
  if (!pool) return;
  await pool.query(
    `delete from child_login_attempts where email_lower like '%studybuddy-e2e.invalid'`
  );
  const left = await cleanupAccounts(pool);
  await pool.end();
  expect(left).toEqual({ users: 0, profiles: 0 });
});

const toast = (page) => page.locator('#toast');

async function addChild(page, name, pin) {
  await page.fill('#c-name', name);
  await page.fill('#c-pin', pin);
  await page.evaluate(() => addChildWithPin());
}

test.describe('Konto & Kinder (Dev-Branch)', () => {
  test.skip(!HAS_ENV, 'E2E_* Variablen fehlen');

  test('Geschwister-PIN wird abgelehnt, Kind meldet sich mit eigener PIN an', async ({
    page,
    browser,
  }) => {
    const { email } = await apiSignUp('kids');
    await loginViaUi(page, email);
    await page.evaluate(() => goPage('children'));
    await expect(page.locator('#c-name')).toBeVisible();

    await addChild(page, 'Anna', 'Gleich2026');
    await expect(toast(page)).toContainText('Anna');
    await addChild(page, 'Ben', 'Gleich2026');
    await expect(toast(page)).toContainText('Geschwisterkind');
    await addChild(page, 'Ben', 'Eigen2026b');
    await expect(toast(page)).toContainText('Ben');

    const kids = await pool.query(
      `select c.name, c.has_pin, (cc.child_id is not null) as cred
         from children c join profiles p on p.id = c.parent_id
         left join child_credentials cc on cc.child_id = c.id
        where p.email = $1 order by c.name`,
      [email]
    );
    expect(kids.rows).toEqual([
      { name: 'Anna', has_pin: true, cred: true },
      { name: 'Ben', has_pin: true, cred: true },
    ]);

    // Kind-Login in frischem Browser-Kontext
    const kid = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    await armOverlayHandler(kid);
    await kid.goto('/');
    await kid.locator('button[onclick="openAuth(\'child\')"]').first().click();
    await kid.fill('#k-em', email);
    await kid.fill('#k-pin', 'Eigen2026b');
    await kid.locator('button[onclick*="doChildLogin"]').click();
    await kid.waitForURL(/\/app\.html/, { timeout: 30_000 });
    const stored = await kid.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toContain('Eigen2026b');
    await expect(kid.locator('body')).toContainText('Ben');
  });

  test('Konto endgültig löschen entfernt alles und führt zur Startseite', async ({ page }) => {
    const { email } = await apiSignUp('del');
    await loginViaUi(page, email);
    await page.evaluate(() => goPage('children'));
    await addChild(page, 'Lösch-Kind', 'Weg2026xy');
    await expect(toast(page)).toContainText('Lösch-Kind');

    page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'LÖSCHEN' : undefined));
    await page.evaluate(() => goPage('settings'));
    await page.locator('button[onclick="deleteAccount()"]').click();
    await page.waitForURL((u) => !u.pathname.includes('app'), { timeout: 30_000 });

    const left = await pool.query(
      `select (select count(*)::int from profiles where email = $1) as profiles,
              (select count(*)::int from neon_auth."user" where email = $1) as users`,
      [email]
    );
    expect(left.rows[0]).toEqual({ profiles: 0, users: 0 });
  });
});
