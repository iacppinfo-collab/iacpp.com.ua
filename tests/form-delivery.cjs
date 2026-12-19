const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = 'https://makpp.test/';
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

async function verify(web3) {
  const endpoint = web3 ? 'https://api.web3forms.com/submit' : 'https://formsubmit.co/ajax/iacpp.info@gmail.com';
  const key = web3 ? '00000000-0000-4000-8000-000000000001' : '';
  const html = source.replace(/name="web3forms-access-key" content="[^"]*"/, `name="web3forms-access-key" content="${key}"`);
  const browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || 'msedge' });
  const requests = [];
  const errors = [];
  let unexpectedRequests = 0;
  let mode = 'success';
  let release;
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    // Serve both configurations locally. No request leaves the test browser.
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (['GET', 'HEAD'].includes(request.method())) {
        if (url.origin !== new URL(base).origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
        if (/^\/assets\/[\w./-]+$/.test(url.pathname)) return route.fulfill({ path: path.join(root, url.pathname) });
        return route.abort();
      }
      if (request.url() === endpoint && request.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } });
      }
      if (request.url() !== endpoint || request.method() !== 'POST') {
        unexpectedRequests += 1;
        return route.abort();
      }
      const contentType = web3 ? 'application/json' : 'application/x-www-form-urlencoded';
      if (!request.headers()['content-type']?.startsWith(contentType)) unexpectedRequests++;
      requests.push(request.postDataJSON());
      if (mode === 'hold') await new Promise(resolve => { release = resolve; });
      if (mode === 'network') return route.abort('failed');
      if (mode === 'timeout') return;
      if (mode === 'html') return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Unexpected response</p>' });
      const responses = {
        success: web3 ? { success: true, body: { message: 'Email sent successfully!' } } : { success: 'true', message: 'Form submitted successfully.' },
        boolean: { success: true },
        hold: { success: true },
        rejected: { success: 'false', message: 'Unable to submit form.' },
        unknown: { message: 'OK' },
        activation: { success: true, message: 'Please activate this form by confirming your email address.' }
      };
      return route.fulfill({
        status: mode === 'server' ? 503 : mode === 'rate-limit' ? 429 : 200,
        contentType: 'application/json', body: JSON.stringify(responses[mode] || { success: false })
      });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install();
    const go = async (route = 'contacts', lang = 'ua') => {
      await page.goto(`${base}?lang=${lang}#${route}`, { waitUntil: 'domcontentloaded' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('form').waitFor();
    };
    const fill = async () => {
      await page.locator('#name').fill('Local Test <example>');
      await page.locator('#email').fill('example@example.invalid');
      await page.locator('#message').fill('Mocked request only. Do not send.');
    };
    const submit = () => page.locator('form [type="submit"]').click();
    const phone = '+380 (00) 000-00-00';
    const waitState = state => page.locator(`.form-status[data-state="${state}"]`).waitFor();

    await go();
    await submit();
    assert.equal(requests.length, 0);
    await fill();
    await page.locator('#email').fill('invalid');
    await submit();
    assert.equal(await page.locator('#email').getAttribute('aria-invalid'), 'true');
    assert.equal(requests.length, 0);

    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const lang of ['ua', 'en']) {
        for (const route of ['contacts', 'membership:join-form', 'partnership']) {
          await go(route, lang);
          assert.equal(await page.locator('.form-availability').count(), route === 'contacts' ? 1 : 0);
          if (route === 'contacts') assert.equal(await page.locator('.form-availability a').innerText(), web3 ? 'Web3Forms' : 'FormSubmit');
          await fill();
          assert.equal(await page.locator('#message').evaluate(field => field.required), route === 'contacts');
          assert.equal(await page.locator('label[for="message"] .required-mark').count(), route === 'contacts' ? 1 : 0);
          const skipMessage = route !== 'contacts' && width === 390;
          if (skipMessage) await page.locator('#message').fill('');
          if (route === 'contacts') {
            assert.equal(await page.locator('#phone').count(), 0);
          } else {
            assert.match(await page.locator('label[for="name"]').innerText(), lang === 'ua' ? /Прізвище, ім’я та по батькові/ : /Surname, first name and patronymic/);
            const tel = page.getByLabel(lang === 'ua' ? 'Контактний номер телефону' : 'Contact phone number');
            assert.equal(await tel.getAttribute('type'), 'tel');
            assert.equal(await tel.getAttribute('autocomplete'), 'tel');
            await tel.fill(phone);
          }
          if (route === 'membership:join-form') assert.equal(await page.locator('#membership-level').count(), 0);
          mode = lang === 'ua' ? 'success' : 'boolean';
          await submit();
          await waitState('sent');
          const payload = requests.at(-1);
          assert.equal(payload.name, 'Local Test <example>');
          assert.equal(payload.email, 'example@example.invalid');
          assert.equal(payload.phone, route === 'contacts' ? undefined : phone);
          if (web3) {
            assert.equal(payload.access_key, key);
            assert.ok(payload.subject);
            assert.ok(!Object.keys(payload).some(field => field.startsWith('_')));
          } else {
            assert.ok(!('access_key' in payload));
            assert.equal(payload._replyto, payload.email);
            assert.equal(payload._template, 'table');
            assert.equal(payload._honey, '');
          }
          assert.ok(payload.form && payload.topic);
          assert.equal(payload.message, skipMessage ? '' : 'Mocked request only. Do not send.');
          assert.equal(payload.language, lang === 'ua' ? 'uk' : 'en');
          const pageUrl = web3 ? payload.page_url : payload._url;
          assert.match(pageUrl, /^https:\/\/makpp\.com\.ua\//);
          assert.equal(pageUrl.includes('C:'), false);
          assert.equal(pageUrl.includes('example.invalid'), false);
          assert.equal(await page.locator('.form-email-action').isVisible(), false);
          assert.equal(await page.locator('form [type="submit"]').isEnabled(), true);
          assert.equal(await page.locator('#name').inputValue(), 'Local Test <example>');
          if (width === 390 && lang === 'ua' && route === 'contacts') await page.locator('.form-shell').screenshot({ path: path.join(os.tmpdir(), 'makpp-form-mobile.png') });
          if (route === 'membership:join-form') {
            assert.equal(payload.topic, lang === 'ua' ? 'Членство' : 'Membership');
            assert.equal(new URL(pageUrl).hash, '#membership:join-form');
            assert.ok(!('membership_level' in payload));
            assert.equal(payload.membership_fee, lang === 'ua' ? '600 грн на рік' : 'UAH 600 per year');
          }
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        }
        await page.goto(`${base}?lang=${lang}#courses`);
        const title = await page.locator('.card h3').first().innerText();
        await page.locator('.course-inquiry').first().click();
        await fill();
        await submit();
        await waitState('sent');
        assert.equal(requests.at(-1).course, title);
        assert.ok(requests.at(-1)[web3 ? 'subject' : '_subject'].endsWith(title));
      }
    }

    await go('partnership');
    await fill();
    await page.locator('#phone').fill('123abc');
    const beforeInvalid = requests.length;
    await submit();
    await waitState('invalid');
    assert.equal(requests.length, beforeInvalid);
    assert.match(await page.locator('#partnership-form-phone-error').innerText(), /номер телефону/);
    await page.locator('#phone').fill(phone);
    mode = 'server';
    await submit();
    await waitState('uncertain');
    const fallback = new URL(await page.locator('.form-email-action').getAttribute('href'));
    assert.ok(fallback.searchParams.get('body').includes(phone));
    await page.locator('[data-lang="en"]').click();
    assert.equal(await page.locator('#phone').inputValue(), phone);
    await page.locator('#phone').fill('');
    mode = 'success';
    await submit();
    await waitState('sent');
    assert.ok(!('phone' in requests.at(-1)));

    for (const lang of ['ua', 'en']) {
      for (const [responseMode, expected] of [['rejected', 'failed'], ['server', 'uncertain'], ['rate-limit', 'limited'], ['network', 'uncertain'], ['html', 'unexpected'], ['unknown', 'unexpected'], ['activation', 'activation'], ['timeout', 'timeout']]) {
        await go(responseMode === 'network' ? 'membership:join-form' : 'contacts', lang);
        await fill();
        mode = responseMode;
        const before = requests.length;
        await submit();
        if (mode === 'timeout') {
          await waitState('sending');
          await page.clock.fastForward(web3 ? 30000 : 135000);
        }
        await waitState(expected);
        assert.equal(requests.length, before + 1, 'Never retry a submission automatically');
        const status = await page.locator('.form-status').innerText();
        assert.doesNotMatch(status, /проблему зі з'єднанням|connection problem/i);
        if (['uncertain', 'unexpected', 'timeout'].includes(expected)) assert.match(status, /дублікат|duplicate/);
        assert.match(await page.locator('.form-email-action').innerText(), /iacpp\.info@gmail\.com/);
        assert.equal(await page.locator('#name').inputValue(), 'Local Test <example>');
        assert.equal(await page.locator('#email').inputValue(), 'example@example.invalid');
        assert.equal(await page.locator('#message').inputValue(), 'Mocked request only. Do not send.');
        assert.equal(await page.locator('form [type="submit"]').isEnabled(), true);
        assert.match(await page.locator('.form-email-action').getAttribute('href'), /^mailto:iacpp.info@gmail.com\?subject=/);
        assert.equal(await page.locator('.form-email-action').isVisible(), true);
        if (lang === 'ua' && responseMode === 'activation') await page.locator('.form-shell').screenshot({ path: path.join(os.tmpdir(), 'makpp-form-activation.png') });
      }
    }

    await go();
    await fill();
    await page.locator('[name="_honey"]').evaluate(el => { el.value = 'bot'; });
    const beforeHoneypot = requests.length;
    await submit();
    await waitState('failed');
    assert.equal(requests.length, beforeHoneypot);

    await go();
    await fill();
    mode = 'hold';
    const beforePending = requests.length;
    const pendingRequest = page.waitForRequest(request => request.url() === endpoint).catch(error => ({ error }));
    await page.locator('form [type="submit"]').evaluate(button => {
      button.click();
      if (!button.disabled) throw new Error('Submit button is not disabled');
      button.click();
    });
    await waitState('sending');
    const pendingResult = await pendingRequest;
    if (pendingResult.error) throw pendingResult.error;
    await page.clock.fastForward(12000);
    assert.match(await page.locator('.form-status').innerText(), /Ще чекаємо/);
    await page.locator('[data-lang="en"]').click();
    if (!web3) await page.clock.fastForward(101000);
    assert.equal(await page.locator('form [type="submit"]').isDisabled(), true);
    assert.match(await page.locator('.form-status').innerText(), /Still waiting/);
    await page.evaluate(() => { location.hash = '#education'; });
    await page.waitForURL('**#education');
    await page.goBack();
    await page.waitForURL('**#contacts');
    assert.equal(await page.locator('form [type="submit"]').isDisabled(), true);
    await page.locator('form').evaluate(form => form.requestSubmit());
    assert.equal(requests.length, beforePending + 1);
    assert.ok(release);
    release();
    await waitState('sent');
    assert.match(await page.locator('.form-status').innerText(), /accepted/);
    await page.locator('.form-shell').screenshot({ path: path.join(os.tmpdir(), 'makpp-form-success.png') });

    assert.equal(unexpectedRequests, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ endpoint, mockedRequests: requests.length, realSubmissions: 0, payloads: 'passed', successAndFailureStates: 'passed', duplicateProtection: 'passed', languageSwitchDuringSubmission: 'passed', viewports: [390, 1440] }, null, 2));
  } finally {
    if (release) release();
    await browser.close();
  }
}

verify(true).then(() => verify(false)).catch(error => { console.error(error); process.exitCode = 1; });
