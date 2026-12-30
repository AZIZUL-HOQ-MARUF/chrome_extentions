// Runs the built content script in the installed Chrome: fake DOMs have no undo, rich text editing or real input events.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright-core';

const TEXT = 'আমি ভাত খাই।';
let browser: Browser;
let page: Page;

before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(() => browser.close());
beforeEach(async () => {
  await page?.close();
  page = await browser.newPage();
  await page.addInitScript(() => { (globalThis as any).chrome = { runtime: { onMessage: { addListener() {} } } }; });
});

async function load(html: string) {
  await page.goto('about:blank');
  await page.setContent(html);
  await page.addScriptTag({ path: 'dist/content.js' });
}
const capture = () => page.evaluate(() => (globalThis as any).banglaVoice.capture());
const insert = (text = TEXT) => page.evaluate((t) => (globalThis as any).banglaVoice.insert(t), text);
const cursor = (id: string, start: number, end = start) =>
  page.evaluate(([i, s, e]) => {
    const el = document.getElementById(i as string) as HTMLInputElement;
    el.focus();
    el.setSelectionRange(s as number, e as number);
  }, [id, start, end]);
const value = (id = 'a') => page.inputValue('#' + id);

for (const [name, html] of [['input', '<input id="a" value="one two">'], ['textarea', '<textarea id="a">one two</textarea>']]) {
  test(`${name}: types at the cursor, fires input, and one undo removes it`, async () => {
    await load(html + '<input id="b">');
    await page.evaluate(() => document.getElementById('a')!.addEventListener('input', (e) => { (window as any).heard = [e.isTrusted, (e as InputEvent).inputType]; }));
    await cursor('a', 4);
    assert.equal(await capture(), 'box');
    assert.equal(await insert(), true);
    assert.equal(await value(), `one ${TEXT} two`);
    assert.deepEqual(await page.evaluate(() => (window as any).heard), [true, 'insertText']);
    await page.keyboard.press('Control+z');
    assert.equal(await value(), 'one two');
  });
}

test('replaces the text that was selected at the start', async () => {
  await load('<input id="a" value="one two">');
  await cursor('a', 0, 3);
  await capture();
  assert.equal(await insert(), true);
  assert.equal(await value(), `${TEXT} two`);
});

test('adds a space after a word at the end of a box', async () => {
  await load('<input id="a" value="one">');
  await cursor('a', 3);
  await capture();
  await insert();
  assert.equal(await value(), `one ${TEXT}`);
});

test('goes back to the remembered box and cursor after focus moved away', async () => {
  await load('<input id="a" value="one two"><input id="b">');
  await cursor('a', 4);
  await capture();
  await page.focus('#b');
  assert.equal(await insert(), true);
  assert.equal(await value(), `one ${TEXT} two`);
  assert.equal(await value('b'), '');
});

test('uses the current cursor if the box was edited meanwhile', async () => {
  await load('<input id="a" value="one">');
  await cursor('a', 0);
  await capture();
  await page.keyboard.type('zero ');
  assert.equal(await insert(), true);
  assert.equal(await value(), `zero ${TEXT} one`);
});

test('contenteditable: remembered cursor inside formatting, input event and undo', async () => {
  await load('<div id="a" contenteditable>one <b id="bold">two</b></div><input id="b">');
  await page.evaluate(() => {
    const a = document.getElementById('a')!;
    a.addEventListener('input', (e) => { (window as any).heard = (e as InputEvent).inputType; });
    a.focus();
    getSelection()!.collapse(document.getElementById('bold')!.firstChild, 3);
  });
  assert.equal(await capture(), 'box');
  await page.focus('#b');
  assert.equal(await insert(), true);
  assert.equal(await page.textContent('#bold'), `two ${TEXT}`);
  assert.equal(await page.evaluate(() => (window as any).heard), 'insertText');
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#a'), 'one two');
});

test('contenteditable whose content was replaced: types at the end', async () => {
  await load('<div id="a" contenteditable>one</div><input id="b">');
  await page.click('#a');
  await capture();
  await page.focus('#b');
  await page.evaluate(() => { document.getElementById('a')!.innerHTML = '<p>new</p>'; });
  assert.equal(await insert(), true);
  assert.equal(await page.textContent('#a'), `new ${TEXT}`);
});

test('text box inside a web component', async () => {
  await load('<div id="host"></div>');
  await page.evaluate(() => {
    const root = document.getElementById('host')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<input><div contenteditable>one</div>';
  });
  for (const selector of ['input', 'div']) {
    await page.locator(`#host ${selector}`).click();
    assert.equal(await capture(), 'box');
    assert.equal(await insert(), true, selector);
  }
});

test('never types into password boxes', async () => {
  await load('<input id="a" type="password"><input id="b" autocomplete="current-password"><input id="c">');
  for (const id of ['a', 'b']) {
    await page.focus('#' + id);
    assert.equal(await capture(), 'password');
    assert.equal(await insert(), false);
    assert.equal(await value(id), '');
  }
  await page.focus('#c');
  await capture();
  await page.evaluate(() => { (document.getElementById('c') as HTMLInputElement).type = 'password'; }); // turned into one meanwhile
  assert.equal(await insert(), false);
  assert.equal(await value('c'), '');
});

test('reports failure when the box is gone, became read-only, or cut the text short', async () => {
  const cases: [string, (el: HTMLInputElement) => void][] = [
    ['gone', (el) => el.remove()],
    ['read-only', (el) => { el.readOnly = true; }],
    ['cut short', (el) => { el.maxLength = 3; }],
  ];
  for (const [name, change] of cases) {
    await load('<input id="a">');
    await page.focus('#a');
    assert.equal(await capture(), 'box');
    await page.locator('#a').evaluate(change as (el: Element) => void);
    assert.equal(await insert(), false, name);
  }
});

test('nothing to type into', async () => {
  await load('<button id="a">x</button><input id="b" type="checkbox"><input id="c" readonly>');
  for (const id of ['a', 'b', 'c']) {
    await page.focus('#' + id);
    assert.equal(await capture(), 'none');
  }
});

test('Google Docs is sent to the clipboard', async () => {
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<div contenteditable autofocus>x</div>' }));
  await page.goto('https://docs.google.com/document/d/abc/edit');
  await page.addScriptTag({ path: 'dist/content.js' });
  assert.equal(await capture(), 'copy');
});
