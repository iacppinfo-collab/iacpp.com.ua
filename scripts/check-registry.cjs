'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const site = 'https://makpp.com.ua/';
const configPath = 'assets/registry-config.js';
const localConfig = fs.readFileSync(path.join(__dirname, '..', configPath), 'utf8');
const window = {};
// Only load the checked-in public settings. Never execute code fetched from the site.
vm.runInNewContext(localConfig, { window });
const { url, publishableKey } = window.MAKPP_REGISTRY_CONFIG;

async function get(label, target, headers) {
  const response = await fetch(target, {
    headers, redirect: 'error', signal: AbortSignal.timeout(15000)
  }).catch(() => { throw new Error(`${label}: connection failed or timed out`); });
  if (!response.ok) throw new Error(`${label}: HTTP ${response.status}`);
  return response.text();
}

async function checkRegistry() {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !publishableKey?.startsWith('sb_publishable_')) {
    throw new Error('Expected a Supabase project URL and a public key');
  }
  // A published status is sufficient to exercise the public read policy, even on an empty registry.
  const endpoint = new URL('/rest/v1/registry_profiles?select=status&status=eq.published&limit=1', url);
  const result = await get('Supabase registry', endpoint, { apikey: publishableKey, Accept: 'application/json' });
  let rows;
  try { rows = JSON.parse(result); } catch { throw new Error('Registry returned invalid JSON'); }
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => row?.status !== 'published')) {
    throw new Error('Unexpected registry response');
  }
  console.log('Supabase: public registry query succeeded');
}

async function checkSite() {
  const html = await get('MAKPP website', site);
  for (const script of [configPath, 'assets/registry-data.js', 'assets/registry.js']) {
    if (!html.includes(`src="${script}`)) throw new Error(`Missing registry script: ${script}`);
  }
  const deployed = await get('Registry configuration', site + configPath);
  if (!deployed.includes(url) || !deployed.includes(publishableKey)) {
    throw new Error('Website registry configuration differs from the repository');
  }
  console.log('Website: registry scripts referenced and public settings match');
}

Promise.allSettled([checkRegistry(), checkSite()]).then(results => {
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(result.reason.message);
      process.exitCode = 1;
    }
  }
});
