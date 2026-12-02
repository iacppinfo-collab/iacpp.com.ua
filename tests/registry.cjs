const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { createPreviewServer } = require('../scripts/preview.cjs');
const root = path.resolve(__dirname, '..');
for (const file of ['registry.js', 'registry-data.js', 'registry-admin.js', 'registry-config.js']) new vm.Script(fs.readFileSync(path.join(root, 'assets', file), 'utf8'));
const schema = fs.readFileSync(path.join(root, 'supabase/registry.sql'), 'utf8');
assert.match(schema, /status = 'published' and consent_confirmed and verified/);
assert.match(schema, /alter table public\.registry_profiles enable row level security/);
assert.match(schema, /alter table public\.registry_admins enable row level security/);
assert.doesNotMatch(schema, /grant (?:all|delete).*to (?:anon|authenticated)/i);

(async () => {
  const server = createPreviewServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'msedge' });
  let realWrites = 0;
  const errors = [];
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).pathname === '/assets/registry-config.js') return route.fulfill({ contentType: 'application/javascript', body: 'window.MAKPP_REGISTRY_CONFIG={url:"",publishableKey:""};' });
      if (!['GET', 'HEAD'].includes(route.request().method())) { realWrites++; return route.abort(); }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 950 });
      for (const lang of ['ua', 'en']) {
        await page.goto(`${base}/?lang=${lang}#registry`);
        await page.locator('.registry-member').waitFor();
        assert.equal(await page.locator('.registry-member').count(), 1);
        assert.equal(await page.locator('.registry-summary strong').textContent(), '0');
        assert.match(await page.locator('.registry-demo-note').first().innerText(), lang === 'ua' ? /Не є членом/ : /Not an IACPP member/);
        assert.equal(await page.locator('a[href*="membership"]').count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.locator('.registry-modes [data-view="list"]').click();
        await page.locator('#registry-search').fill('not-a-member');
        assert.equal(await page.locator('.registry-member').count(), 0);
        await page.locator('[data-reset]').click();
        await page.locator('#registry-country').selectOption('UA');
        await page.locator('#registry-specialty').selectOption(lang === 'ua' ? 'Демонстрація' : 'Demonstration');
        assert.equal(await page.locator('.registry-member').count(), 1);
        await page.locator('[data-profile]').click();
        assert.equal(await page.locator('dialog').evaluate(d => d.open), true);
        assert.equal(await page.locator('dialog a').count(), 0);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('dialog').evaluate(d => d.open), false);
        await page.locator('[data-map-profile]').click();
        await page.locator('.registry-pin').waitFor();
        assert.equal(await page.locator('.registry-pin').count(), 1);
        await page.locator('.leaflet-popup button').click();
        await page.locator('.registry-dialog-close').click();
        await page.locator('.registry-map-reset').click();
        if (lang === 'ua' && [390, 1440].includes(width)) {
          await page.locator('.registry-map img.leaflet-tile-loaded').first().waitFor();
          await page.waitForFunction(() => [...document.querySelectorAll('.registry-map img.leaflet-tile')].every(image => image.complete && image.naturalWidth > 0));
          await page.evaluate(() => { document.activeElement?.blur(); scrollTo({ top: 0, behavior: 'instant' }); });
          await page.screenshot({ path: path.join(os.tmpdir(), `makpp-registry-${width}.png`), fullPage: true });
        }
        await page.goto(`${base}/registry-admin.html?lang=${lang}`);
        assert.equal(await page.locator('form').count(), 0);
        assert.match(await page.locator('main').innerText(), lang === 'ua' ? /не підключена/ : /not connected/);
      }
    }
    await page.goto(`${base}/?lang=ua#registry`);
    await page.locator('.registry-member').waitFor();
    await page.locator('[data-lang="en"]').click();
    await page.locator('.registry-member').waitFor();
    assert.match(await page.locator('.registry-member h3').innerText(), /Example/);
    await page.goto(`${base}/?lang=ua#news`);
    await page.goBack();
    await page.locator('.registry-member').waitFor();
    await page.reload();
    await page.locator('.registry-member').waitFor();

    const admin = await browser.newContext();
    const records = [];
    let writes = 0, allowed = true, rejectSave = false;
    const userId = '11111111-1111-4111-8111-111111111111';
    const token = `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.test`;
    await admin.route('**/*', async route => {
      const request = route.request(); const url = new URL(request.url());
      const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (url.pathname === '/assets/registry-config.js') return route.fulfill({ contentType: 'application/javascript', body: 'window.MAKPP_REGISTRY_CONFIG={url:"https://registry-test.supabase.co",publishableKey:"sb_publishable_test"};' });
      if (url.hostname === 'registry-test.supabase.co') {
        if (url.pathname === '/auth/v1/token') return json({ access_token: token, refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600, user: { id: userId, email: 'admin@example.invalid', aud: 'authenticated' } });
        if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
        if (url.pathname === '/rest/v1/registry_admins') return json(allowed ? { user_id: userId } : null);
        if (url.pathname === '/rest/v1/registry_profiles') {
          if (request.method() === 'GET') return json(url.searchParams.has('status') ? records.filter(p => p.status === 'published' && p.verified && p.consent_confirmed) : records);
          writes++;
          if (rejectSave) return json({ message: 'Mock unavailable', code: 'TEST' }, 503);
          const payload = request.postDataJSON();
          const record = { ...payload, id: '22222222-2222-4222-8222-222222222222', updated_at: new Date().toISOString() };
          records[0] = record;
          return json(record, request.method() === 'POST' ? 201 : 200);
        }
        throw new Error(`Unexpected mocked endpoint ${request.url()}`);
      }
      if (!['GET', 'HEAD'].includes(request.method())) { realWrites++; return route.abort(); }
      return route.continue();
    });
    const panel = await admin.newPage();
    panel.on('pageerror', error => errors.push(error.message));
    await panel.goto(`${base}/registry-admin.html`);
    await panel.locator('#admin-email').fill('admin@example.invalid');
    await panel.locator('#admin-password').fill('local-mock-password');
    await panel.locator('form button').click();
    await panel.locator('#profile-editor').waitFor();
    const values = { member_number: 'TEST-001', country_code: 'UA', display_name_ua: 'Тестовий профіль', display_name_en: 'Test profile', country_name_ua: 'Україна', country_name_en: 'Ukraine', city_name_ua: 'Київ', city_name_en: 'Kyiv', latitude: '50.45', longitude: '30.52' };
    for (const [key, value] of Object.entries(values)) await panel.locator(`[name="${key}"]`).fill(value);
    await panel.locator('[name="status"]').selectOption('published');
    await panel.locator('#profile-editor button').click();
    assert.equal(writes, 0);
    assert.match(await panel.locator('.admin-status').innerText(), /підтвердьте/);
    await panel.locator('[name="verified"]').check();
    await panel.locator('[name="consent_confirmed"]').check();
    rejectSave = true;
    await panel.locator('#profile-editor button').click();
    await panel.locator('.admin-status[data-error="true"]').waitFor();
    assert.equal(await panel.locator('[name="display_name_ua"]').inputValue(), 'Тестовий профіль');
    rejectSave = false;
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.equal(records[0].status, 'published');
    const publicPage = await admin.newPage();
    await publicPage.goto(`${base}/?lang=ua#registry`);
    await publicPage.locator('.registry-member').waitFor();
    assert.equal(await publicPage.locator('.registry-demo-note').count(), 0);
    assert.equal(await publicPage.locator('.registry-summary strong').textContent(), '1');
    await panel.locator('[name="status"]').selectOption('hidden');
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    await publicPage.reload();
    await publicPage.locator('.registry-empty').waitFor();
    assert.equal(await publicPage.locator('.registry-member').count(), 0);
    await panel.locator('[data-signout]').click();
    await panel.locator('#admin-email').waitFor();
    allowed = false;
    await panel.locator('#admin-email').fill('unauthorised@example.invalid');
    await panel.locator('#admin-password').fill('local-mock-password');
    await panel.locator('form button').click();
    await panel.locator('.admin-status[data-error="true"]').waitFor();
    assert.equal(await panel.locator('#profile-editor').count(), 0);
    assert.equal(realWrites, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ languages: 2, widths: [320, 390, 768, 1440], searchAndFilters: 'passed', mapAndProfile: 'passed', hiddenMembership: 'preserved', mockedAdminWrites: writes, realWrites, liveDatabaseRLS: 'pending owner setup' }, null, 2));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
