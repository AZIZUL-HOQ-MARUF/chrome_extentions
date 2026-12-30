import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright-core';

let browser: Browser;
let page: Page;

before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(() => browser.close());
beforeEach(async () => {
  await page?.close();
  page = await browser.newPage();
  // A strict site, as many are: no inline styles, no scripts
  await page.route('**/*', (r) => r.fulfill({
    contentType: 'text/html',
    headers: { 'content-security-policy': "default-src 'none'; require-trusted-types-for 'script'" },
    body: '<input id="a" autofocus>',
  }));
  await page.goto('https://strict.test/');
  await page.evaluate(() => {
    const w = window as any;
    w.sent = [];
    w.pageKeys = [];
    w.chrome = { runtime: { onMessage: { addListener: (f: unknown) => { w.deliver = f; } }, sendMessage: (m: unknown) => w.sent.push(m) } };
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (o) { return (w.root = attach.call(this, o)); };
    document.addEventListener('keydown', (e) => w.pageKeys.push(e.key));
  });
  const { readFile } = await import('node:fs/promises');
  const script = await readFile('dist/content.js', 'utf8');
  await (await page.context().newCDPSession(page)).send('Runtime.evaluate', { expression: script }); // a script tag would be blocked
  await page.focus('#a');
});

const show = (pill: unknown) => page.evaluate((p) => (window as any).deliver({ pill: p }), pill);
const text = () => page.evaluate(() => (document.querySelector('bangla-voice-pill') ? (window as any).root.textContent : null));

test('shows live text without taking the focus, styled even on strict sites', async () => {
  await show({ kind: 'rec', label: 'Listening', text: 'আমি ভাত' });
  assert.equal(await text(), 'ListeningEsc to cancelআমি ভাত');
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'a');
  const [background, top] = await page.evaluate(() => {
    const pill = (window as any).root.querySelector('.pill');
    return [getComputedStyle(pill).backgroundColor, pill.getBoundingClientRect().top];
  });
  assert.equal(background, 'rgb(31, 31, 31)');
  assert.equal(top, 12);
  await show(null);
  assert.equal(await text(), null);
});

test('shows only the latest words of a long text', async () => {
  await show({ kind: 'rec', label: 'Listening', text: Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ') });
  const shown = (await text())!;
  assert.ok(shown.includes('… w24 ') && shown.endsWith('w39') && !shown.includes('w23'), shown);
});

test('Esc cancels and stays hidden from the page, but only while dictating', async () => {
  const seen = () => page.evaluate(() => [(window as any).sent.length, (window as any).pageKeys.length]);
  await page.keyboard.press('Escape');
  assert.deepEqual(await seen(), [0, 1]);
  await show({ kind: 'busy', label: 'Working' });
  await page.keyboard.press('Escape');
  assert.deepEqual(await seen(), [1, 1]);
  assert.deepEqual(await page.evaluate(() => (window as any).sent[0]), { cmd: 'cancel' });
  assert.equal(await text(), null);
  await show({ kind: 'error', label: 'No speech was heard.' });
  await page.keyboard.press('Escape');
  assert.deepEqual(await seen(), [1, 2]);
});
