import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsSectionFromUrl, urlWithSettings } from './settingsUrl.js';
import { SECTIONS } from './components/settings/settingsSections.js';

test('distinguishes closed settings, mobile list and each valid section', () => {
  assert.equal(settingsSectionFromUrl('https://app.test/?chat=123'), null);
  assert.equal(settingsSectionFromUrl('https://app.test/?settings='), '');
  for (const { id } of SECTIONS) assert.equal(settingsSectionFromUrl(`https://app.test/?settings=${id}`), id);
  assert.equal(settingsSectionFromUrl('https://app.test/?settings=unknown'), 'general');
});
test('settings navigation preserves chat, unrelated query and hash', () => {
  const original = 'https://app.test/path?chat=a%2Fb&lang=vi#anchor';
  for (const section of ['', 'account', 'data']) {
    const next = new URL(urlWithSettings(original, section));
    assert.equal(next.searchParams.get('settings'), section);
    assert.equal(next.searchParams.get('chat'), 'a/b');
    assert.equal(next.searchParams.get('lang'), 'vi');
    assert.equal(next.hash, '#anchor');
    assert.equal(urlWithSettings(next, null), original);
  }
});
test('replaces rather than duplicates the settings parameter', () => {
  const next = new URL(urlWithSettings('https://app.test/?settings=about&settings=data', 'memory'));
  assert.deepEqual(next.searchParams.getAll('settings'), ['memory']);
  assert.equal(new URL(urlWithSettings(next, null)).searchParams.has('settings'), false);
});
