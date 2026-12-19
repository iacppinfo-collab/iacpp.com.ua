const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { createPreviewServer } = require('../scripts/preview.cjs');
const root = path.resolve(__dirname, '..');
for (const file of ['registry.js', 'registry-data.js', 'registry-admin.js', 'registry-config.js']) new vm.Script(fs.readFileSync(path.join(root, 'assets', file), 'utf8'));
const schema = fs.readFileSync(path.join(root, 'supabase/registry.sql'), 'utf8');
const expectedSpecialties = {
  ua: ['Клінічна психологія та психологія травми', 'Клінічна психологія та психотерапія дітей та підлітків', 'Клінічна психологія та сімейна психотерапія', 'Клінічна супервізія', 'Викладання психологічного консультування та психотерапія травми'],
  en: ['Clinical psychology and trauma psychology', 'Clinical psychology and psychotherapy for children and adolescents', 'Clinical psychology and family psychotherapy', 'Clinical supervision', 'Teaching psychological counselling and trauma psychotherapy']
};
assert.match(schema, /using \(status = 'published'\)/);
assert.doesNotMatch(schema, /status = 'published' and consent_confirmed|check \(status <> 'published'/);
assert.match(schema, /alter table public\.registry_profiles enable row level security/);
assert.match(schema, /alter table public\.registry_admins enable row level security/);
assert.doesNotMatch(schema, /grant (?:all|delete).*to (?:anon|authenticated)/i);
assert.doesNotMatch(schema, /(?:member_number text|country_code text|latitude numeric\(6,2\)|longitude numeric\(6,2\)) not null/);
assert.doesNotMatch(schema, /length\(trim\((?:display_name|country_name|city_name)->>/);
const optionalMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_optional_profile_fields.sql'), 'utf8');
assert.doesNotMatch(optionalMigration, /alter policy|disable row level security|\bgrant\b|\bdelete\s+from\b|\bupdate\s+public/i);
const dataScope = { window: {}, URL };
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/registry-data.js'), 'utf8'), dataScope);
const { hasCoordinates } = dataScope.window.RegistryData;
for (const value of [null, undefined, '', ' ', 'wrong', NaN, Infinity]) {
  assert.equal(hasCoordinates({ latitude: value, longitude: 30 }), false);
  assert.equal(hasCoordinates({ latitude: 50, longitude: value }), false);
}
assert.equal(hasCoordinates({ latitude: 0, longitude: 0 }), true);
assert.equal(hasCoordinates({ latitude: '50.45', longitude: '30.52' }), true);
assert.equal(hasCoordinates({ latitude: 86, longitude: 30 }), false);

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
        assert.equal(await page.locator('.page-hero a[href="#membership:join-form"]').isVisible(), true);
        assert.equal(await page.locator('a[href="#membership"]').count(), 0);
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
          if (request.method() === 'GET') {
            assert.equal(url.searchParams.has('verified'), false);
            assert.equal(url.searchParams.has('consent_confirmed'), false);
            return json(url.searchParams.has('status') ? records.filter(p => p.status === 'published') : records);
          }
          writes++;
          if (rejectSave) return json({ message: 'Mock unavailable', code: 'TEST' }, 503);
          const payload = request.postDataJSON();
          assert.equal(Object.hasOwn(payload, 'verified'), false);
          assert.equal(Object.hasOwn(payload, 'consent_confirmed'), false);
          const id = request.method() === 'POST' ? randomUUID() : url.searchParams.get('id').replace(/^eq\./, '');
          const index = records.findIndex(record => record.id === id);
          const record = { verified: false, consent_confirmed: false, ...records[index], ...payload, id, updated_at: new Date().toISOString() };
          if (index < 0) records.push(record); else records[index] = record;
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
    for (const lang of ['en', 'ua']) {
      await panel.locator(`[data-lang="${lang}"]`).click();
      assert.equal(await panel.locator('[name="verified"], [name="consent_confirmed"]').count(), 0);
      assert.equal(await panel.locator('#profile-editor [required]').count(), 0);
      assert.doesNotMatch(await panel.locator('#profile-editor').innerText(), /\*/);
      assert.equal(await panel.locator('#profile-editor input[type="checkbox"]').count(), 7);
      assert.equal(await panel.locator('[name="specialties_ua"], [name="specialties_en"]').count(), 0);
      assert.deepEqual(await panel.locator('.admin-specialty-options label span').allTextContents(), expectedSpecialties[lang]);
      for (const width of [320, 1440]) {
        await panel.setViewportSize({ width, height: 950 });
        assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await panel.screenshot({ path: path.join(os.tmpdir(), `makpp-admin-status-${lang}-${width}.png`), fullPage: true });
      }
    }
    assert.equal(await panel.locator('[name="status"]').inputValue(), 'draft');
    const values = { member_number: 'TEST-001', country_code: 'UA', display_name_ua: 'Тестовий профіль', display_name_en: 'Test profile', country_name_ua: 'Україна', country_name_en: 'Ukraine', city_name_ua: 'Київ', city_name_en: 'Kyiv', latitude: '50.45', longitude: '30.52' };
    for (const [key, value] of Object.entries(values)) await panel.locator(`[name="${key}"]`).fill(value);
    await panel.locator('[name="specialty"]').first().focus();
    await panel.keyboard.press('Space');
    assert.equal(await panel.locator('[name="specialty"]').first().isChecked(), true);
    assert.notEqual(await panel.locator('[name="specialty"]').first().evaluate(el => getComputedStyle(el).outlineStyle), 'none');
    for (let index = 1; index < 5; index++) await panel.locator('[name="specialty"]').nth(index).check();
    for (const width of [320, 1440]) {
      await panel.setViewportSize({ width, height: 950 });
      assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await panel.locator('.admin-specialties').screenshot({ path: path.join(os.tmpdir(), `makpp-specialties-selected-${width}.png`) });
    }
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.equal(records[0].status, 'draft');
    assert.deepEqual(records[0].specialties, expectedSpecialties);
    for (const index of [1, 2, 4]) await panel.locator('[name="specialty"]').nth(index).uncheck();
    const publicPage = await admin.newPage();
    await publicPage.goto(`${base}/?lang=ua#registry`);
    await publicPage.locator('.registry-empty').waitFor();
    assert.equal(await publicPage.locator('.registry-member').count(), 0);
    await panel.locator('[name="status"]').selectOption('published');
    rejectSave = true;
    await panel.locator('#profile-editor button').click();
    await panel.locator('.admin-status[data-error="true"]').waitFor();
    assert.equal(await panel.locator('[name="display_name_ua"]').inputValue(), 'Тестовий профіль');
    assert.equal(await panel.locator('[name="specialty"]:checked').count(), 2);
    rejectSave = false;
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.equal(records[0].status, 'published');
    assert.equal(records[0].verified, false);
    assert.equal(records[0].consent_confirmed, false);
    assert.deepEqual(records[0].specialties, { ua: [expectedSpecialties.ua[0], expectedSpecialties.ua[3]], en: [expectedSpecialties.en[0], expectedSpecialties.en[3]] });
    await panel.locator('[data-lang="en"]').click();
    assert.equal(await panel.getByRole('checkbox', { name: expectedSpecialties.en[0], exact: true }).isChecked(), true);
    assert.equal(await panel.getByRole('checkbox', { name: expectedSpecialties.en[3], exact: true }).isChecked(), true);
    await panel.locator('[data-lang="ua"]').click();
    await publicPage.reload();
    await publicPage.locator('.registry-member').waitFor();
    assert.equal(await publicPage.locator('.registry-demo-note').count(), 0);
    assert.equal(await publicPage.locator('.registry-summary strong').textContent(), '1');
    for (const lang of ['ua', 'en']) {
      await publicPage.goto(`${base}/?lang=${lang}#registry`);
      await publicPage.locator('.registry-member').waitFor();
      await publicPage.locator('#registry-specialty').selectOption(expectedSpecialties[lang][3]);
      assert.equal(await publicPage.locator('.registry-member').count(), 1);
      await publicPage.setViewportSize({ width: 320, height: 950 });
      assert.equal(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await panel.locator('[name="status"]').selectOption('hidden');
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    await publicPage.reload();
    await publicPage.locator('.registry-empty').waitFor();
    assert.equal(await publicPage.locator('.registry-member').count(), 0);
    records[0].specialties = { ua: [' клінічна СУПЕРВІЗІЯ ', 'Раніше внесений тестовий напрям'], en: ['Clinical supervision', 'Previously saved test specialty'] };
    await panel.locator('[data-reload]').click();
    await panel.locator('.admin-specialty-previous').waitFor();
    assert.equal(await panel.locator('.admin-specialty-options input:checked').count(), 1);
    assert.equal(await panel.locator('.admin-specialty-previous input:checked').count(), 2);
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.deepEqual(records[0].specialties, { ua: [expectedSpecialties.ua[3], 'Раніше внесений тестовий напрям'], en: [expectedSpecialties.en[3], 'Previously saved test specialty'] });
    for (const checkbox of await panel.locator('[name="specialty"]').all()) await checkbox.uncheck();
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.deepEqual(records[0].specialties, { ua: [], en: [] });

    // Missing fields stay missing: no invented translations, member numbers or map coordinates.
    for (const input of await panel.locator('#profile-editor input:not([type="checkbox"]), #profile-editor textarea').all()) await input.fill('');
    await panel.locator('[name="status"]').selectOption('published');
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    for (const key of ['member_number', 'country_code', 'latitude', 'longitude']) assert.equal(records[0][key], null);
    for (const key of ['display_name', 'country_name', 'city_name']) assert.deepEqual(records[0][key], { ua: '', en: '' });
    for (const lang of ['ua', 'en']) {
      await publicPage.goto(`${base}/?lang=${lang}#registry`);
      await publicPage.locator('.registry-member').waitFor();
      assert.equal(await publicPage.locator('.registry-member h3').innerText(), lang === 'ua' ? 'Профіль без імені' : 'Unnamed profile');
      assert.equal(await publicPage.locator('[data-map-profile]').count(), 0);
      assert.equal(await publicPage.locator('.registry-member .registry-detail, .registry-member .registry-location, .registry-member .registry-number').count(), 0);
      for (const filter of ['country', 'city']) assert.equal(await publicPage.locator(`#registry-${filter} option`).count(), 1);
      await publicPage.locator('[data-profile]').click();
      assert.equal(await publicPage.locator('dialog p').count(), 0);
      await publicPage.locator('.registry-dialog-close').click();
      await publicPage.locator('[data-view="map"]').click();
      await publicPage.locator('.leaflet-container').waitFor();
      assert.equal(await publicPage.locator('.registry-pin').count(), 0);
    }
    await panel.locator('[data-new]').click();
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.equal(records.length, 2);
    assert.equal(records[1].member_number, null);
    assert.equal(records[1].status, 'draft');
    await panel.locator('[data-reload]').click();
    await panel.waitForFunction(() => document.querySelector('.admin-status')?.textContent === '');
    assert.equal(await panel.locator('.admin-profiles button').count(), 2);
    assert.notEqual(await panel.locator('.admin-profiles button').nth(0).innerText(), await panel.locator('.admin-profiles button').nth(1).innerText());
    await panel.locator('[name="display_name_ua"]').fill('Лише українською');
    await panel.locator('[name="country_name_ua"]').fill('Україна');
    await panel.locator('[name="city_name_ua"]').fill('Київ');
    await panel.locator('[name="latitude"]').fill('50.45');
    await panel.locator('[name="status"]').selectOption('published');
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    assert.equal(records[1].latitude, 50.45);
    assert.equal(records[1].longitude, null);
    assert.equal(records[1].display_name.en, '');
    assert.equal(records[1].display_name.ua, 'Лише українською');
    for (const lang of ['ua', 'en']) {
      await publicPage.goto(`${base}/?lang=${lang}#registry`);
      await publicPage.locator('.registry-member').first().waitFor();
      await publicPage.locator('#registry-country').selectOption({ label: 'Україна' });
      await publicPage.locator('#registry-city').selectOption({ label: 'Київ' });
      assert.equal(await publicPage.locator('.registry-member').count(), 1);
      assert.equal(await publicPage.locator('.registry-member h3').innerText(), 'Лише українською');
      assert.equal(await publicPage.locator('.registry-location').innerText(), 'Київ, Україна');
      assert.equal(await publicPage.locator('[data-map-profile]').count(), 0);
      for (const width of [320, 1440]) {
        await publicPage.setViewportSize({ width, height: 950 });
        assert.equal(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await publicPage.screenshot({ path: path.join(os.tmpdir(), `makpp-optional-public-${lang}-${width}.png`), fullPage: true });
      }
    }
    for (const [field, value] of Object.entries({ public_email: 'wrong-email', country_code: 'U', website_url: 'http://example.com', latitude: '90' })) {
      const previous = await panel.locator(`[name="${field}"]`).inputValue();
      await panel.locator(`[name="${field}"]`).fill(value);
      const before = writes;
      await panel.locator('#profile-editor button').click();
      await panel.getByText('Перевірте формат заповнених полів.', { exact: true }).waitFor();
      assert.equal(writes, before);
      await panel.locator(`[name="${field}"]`).fill(previous);
    }
    await panel.locator('[name="longitude"]').fill('30.52');
    await panel.locator('#profile-editor button').click();
    await panel.getByText('Профіль збережено.', { exact: true }).waitFor();
    await publicPage.reload();
    await publicPage.locator('[data-map-profile]').waitFor();
    await publicPage.locator('[data-map-profile]').click();
    await publicPage.locator('.registry-pin').waitFor();
    assert.equal(await publicPage.locator('.registry-pin').count(), 1);
    assert.equal(await publicPage.locator('.leaflet-popup button').innerText(), 'Лише українською');
    for (const width of [320, 1440]) {
      await panel.setViewportSize({ width, height: 950 });
      assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await panel.screenshot({ path: path.join(os.tmpdir(), `makpp-optional-editor-${width}.png`), fullPage: true });
    }
    await panel.locator('[data-signout]').click();
    await panel.locator('#admin-email').waitFor();
    assert.equal(await panel.locator('form [required]').count(), 2);
    allowed = false;
    await panel.locator('#admin-email').fill('unauthorised@example.invalid');
    await panel.locator('#admin-password').fill('local-mock-password');
    await panel.locator('form button').click();
    await panel.locator('.admin-status[data-error="true"]').waitFor();
    assert.equal(await panel.locator('#profile-editor').count(), 0);
    assert.equal(realWrites, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ languages: 2, widths: [320, 390, 768, 1440], searchAndFilters: 'passed', mapAndProfile: 'passed', specialtySelectionAndTranslation: 'passed', optionalFieldsAndBlankProfiles: 'passed', oneLanguageOnly: 'passed', partialCoordinatesExcludedFromMap: true, suppliedFieldValidation: 'passed', legacySpecialtiesPreserved: true, statusOnlyPublication: 'passed', legacyFlagsUntouched: true, draftAndHiddenExcluded: true, unauthorisedAdminDenied: true, hiddenMembership: 'preserved', mockedAdminWrites: writes, realWrites, liveDatabaseRLS: 'not exercised by mocked tests' }, null, 2));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
