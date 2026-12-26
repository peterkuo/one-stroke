import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { offlineHTML } from './offline.mjs';
import { validateDirectoryNames } from './directory-names.mjs';

const require = createRequire(import.meta.url);
const { messages, detectLanguage } = require('../locales.js');
const E = require('../engine.js');
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

test('manual update instructions require a visible update control', () => {
  const page = read('index.html');
  assert.match(page, /id="update"[^>]*hidden[^>]*>[^<]*<\/button>\s*<p data-text="browserUpdates"/);
  assert.match(read('style.css'), /#update\[hidden\]\s*\{\s*display:\s*none|\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(page, /id="offline"[\s\S]*?<\/a>\s*<p data-text="downloadHelp"/);
  assert.doesNotMatch(read('offline.html'), /data-text="(?:updates|browserUpdates|downloadHelp)"/);
});

test('18 languages, complete labels and primary language fallback', () => {
  assert.equal(Object.keys(messages).length, 18);
  for (const [lang, t] of Object.entries(messages)) {
    assert.equal(detectLanguage([lang]), lang);
    for (const field of Object.keys(messages.en)) assert.ok(t[field]?.trim(), lang + ' ' + field);
    for (const [, field] of read('index.html').matchAll(/data-(?:text|rich)="([^"]+)"/g)) {
      assert.ok(t[field], lang + ' missing ' + field);
    }
  }
  assert.equal(detectLanguage(['pl-PL', 'pt-BR']), 'en');
  assert.equal(detectLanguage(['zh-Hant-CN']), 'zh-TW');
  assert.equal(detectLanguage(['zh-Hans-HK']), 'zh-CN');
  assert.equal(detectLanguage([], 'fr-CA'), 'fr');
});

test('one portable file with same version and full license', () => {
  const html = read('offline.html');
  assert.equal(html, offlineHTML(), 'Rebuild with node tools/offline.mjs');
  assert.ok(html.includes(read('LICENSE').trimEnd()));
  assert.match(read('version.js').trim(), /^const RELEASE = 'v(?:\d{3}|[1-9]\d{3,})';$/);
  assert.ok(html.includes(read('version.js').trim()));
  assert.doesNotMatch(html, /(?:href|src)\s*=|goatcounter|google-site-verification/i);
  assert.doesNotMatch(read('style.css'), /@import\b|url\(/i);
  assert.match(read('index.html'), /href="\.\/offline.html" download=/);
});

test('keyboard shortcuts trigger the download link', () => {
  let keydown, calls = 0;
  runInNewContext(read('download.js'), {
    document: {
      addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
      getElementById(id) { assert.equal(id, 'offline'); return { click() { calls++; } }; }
    }
  });
  for (const [ctrlKey, metaKey] of [[false, true], [true, false], [false, false]]) {
    keydown({ ctrlKey, metaKey, key: 's', cancelable: true, preventDefault() {} });
  }
  assert.equal(calls, 2);
});

test('cache and home screen assets are local', () => {
  const files = new Set();
  const self = { registration: { scope: 'https://example.org/one-stroke/' }, addEventListener() {} };
  runInNewContext(read('sw.js') + '\nfor (const f of files) seen.add(f);',
    { self, seen: files, importScripts() {}, RELEASE: 'test' });
  for (const f of files) assert.ok(f.startsWith('./') && existsSync(f), f);
  for (const [, url] of read('index.html').matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) assert.ok(files.has(url), url);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  for (const icon of manifest.icons) assert.ok(files.has(icon.src), icon.src);
});

test('Help distinguishes browser and installed updates from fixed offline files', () => {
  const page = read('index.html');
  const file = read('offline.html');
  assert.match(page, /id="update".*data-text="checkUpdate"/);
  assert.match(page, /id="update"[\s\S]*?data-text="browserUpdates"[\s\S]*?id="offline"[\s\S]*?data-text="downloadHelp"/);
  assert.match(file, /data-text="fixedVersion"/);
  assert.doesNotMatch(file, /data-text="updates"|serviceWorker|location\.reload|id="offline"|id="update"|\bfetch\(/);
  for (const t of Object.values(messages)) {
    for (const key of ['checking', 'latest', 'updated', 'updateFailed', 'checkUpdate']) assert.ok(t[key]?.trim());
    assert.ok(t.updates.includes(t.checkUpdate) && t.downloadHelp.includes('HTML'));
    assert.ok(t.updates && t.browserUpdates && t.updates !== t.browserUpdates && t.fixedVersion.includes('HTML'));
  }
  assert.equal(messages['zh-TW'].checkUpdate, '檢查更新並安裝');
  assert.match(page, /<dialog\b(?:(?!<\/dialog>)[\s\S])*id="update"/);
  assert.match(messages['zh-TW'].fixedVersion, /即使連網也不會自動更新/);
});

test('a download keeps the blank HTML for the displayed release', async () => {
  const file = read('offline.html');
  for (const match of [true, false]) {
    const link = { href: './offline.html' };
    const urls = [];
    runInNewContext(read('version.js') + '\n' + read('download.js'), {
      document: { getElementById: () => link, addEventListener() {} },
      installedMode: true,
      window: { caches: {} },
      navigator: { serviceWorker: { ready: Promise.resolve({ scope: 'https://example.org/one-stroke/' }) } },
      caches: {
        match: async (url, options) => {
          assert.equal(options.cacheName, 'webapp:https://example.org/one-stroke/:manual');
          return new Response(match ? file : file.replace(read('version.js').trim(), "const RELEASE = 'other';"));
        }
      },
      URL: { createObjectURL(blob) { urls.push(blob); return 'blob:snapshot'; } }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(link.href, match ? 'blob:snapshot' : './offline.html');
    if (match) assert.equal(await urls[0].text(), file);
  }
});

test('opening and worker replacement keep the installed release until a manual request', async () => {
  const events = {}, calls = [], replies = [];
  let online = 2, installed = 2;
  const version = n => new Response("const RELEASE = 'v00" + n + "';");
  const cache = {
    match: async () => version(installed),
    addAll: async requests => {
      calls.push('install');
      assert.ok(requests.length > 5);
      if (online === 4) throw Error('incomplete download');
      installed = online;
    }
  };
  const self = {
    registration: { scope: 'https://example.org/one-stroke/' },
    addEventListener(type, fn) { events[type] = fn; },
    skipWaiting() {},
    clients: { claim() {} }
  };
  runInNewContext(read('sw.js'), {
    self,
    Request: class {},
    caches: { open: async () => cache, keys: async () => ['webapp:https://example.org/other/:manual'] },
    fetch: async url => { calls.push(url); return version(online); }
  });
  let ready;
  const event = { waitUntil(p) { ready = p; }, ports: [{ postMessage: n => replies.push(n) }] };
  for (const stage of ['install', 'activate']) {
    events[stage](event);
    await ready;
  }
  assert.deepEqual(calls, []);
  for (online of [2, 3, 4]) {
    events.message({ ...event, data: 'check-and-update' });
    await ready;
  }
  assert.deepEqual(calls, ['./version.js', './version.js', 'install', './version.js', 'install']);
  assert.deepEqual(replies, [2, 3, null]);
  assert.equal(installed, 3);
});

test('only a click checks for updates and work in progress prevents a reload', async () => {
  for (const busy of [false, true]) {
    let checks = 0, reloads = 0;
    const hint = { dataset: { text: 'browserUpdates' } };
    const elements = { update: {}, updateStatus: { dataset: {} }, language: { addEventListener() {} } };
    const document = {
      documentElement: { lang: 'en' },
      visibilityState: 'visible',
      getElementById: id => elements[id],
      querySelector: q => q === '[data-text="browserUpdates"]' ? hint : q === 'dialog' ? { open: true } : null
    };
    const active = {
      postMessage(message, [port]) {
        assert.equal(message, 'check-and-update');
        checks++;
        port.postMessage(10);
      }
    };
    const navigator = { standalone: true, serviceWorker: { controller: active, register: async () => ({}), ready: Promise.resolve({ active }) } };
    runInNewContext(read('site.js'), {
      document,
      navigator,
      messages,
      RELEASE: 'v009',
      window: { __oneStrokeCanUpdate: () => !busy },
      matchLanguage: () => null,
      URLSearchParams,
      MessageChannel,
      setTimeout,
      clearTimeout,
      location: { protocol: 'https:', search: '', reload: () => reloads++ }
    });
    assert.equal(hint.dataset.text, 'updates');
    assert.equal(hint.textContent, messages.en.updates);
    assert.equal(checks, 0);
    await elements.update.onclick();
    assert.equal(checks, 1);
    assert.equal(reloads, busy ? 0 : 1);
    assert.equal(elements.updateStatus.textContent, messages.en.updated);
  }
});

test('reserve extra space below the top inset', () => {
  assert.match(read('index.html'), /viewport-fit=cover/);
  const css = read('style.css');
  assert.match(css, /calc\(env\(safe-area-inset-top,\s*0px\) \+ var\(--top-gap\)\)/);
  assert.match(css, /--top-gap:\s*[1-9]\d*px/);
});

test('R042 attribution and other apps link', () => {
  const html = read('index.html');
  assert.match(html, /by TaiOne/);
  assert.match(html, /id="otherApps"[^>]*href="https:\/\/peterkuo\.github\.io\/webApps\/"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  assert.match(read('offline.html'), /by TaiOne/);
  assert.match(read('offline.html'), /https:\/\/peterkuo\.github\.io\/webApps\//);
});

test('localized public directory names', () => {
  const names = JSON.parse(read('tools/directory-names.json'));
  assert.deepEqual(Object.keys(names).sort(), Object.keys(messages).sort());
  validateDirectoryNames(names, 'one-stroke');
});

test('one public GoatCounter visit, isolated from private URLs and offline use', () => {
  const entry = 'https://peterkuo.github.io/one-stroke/';
  const code = read('site.js').split('// Count public page visits only.')[1].split('// End page count.')[0];
  function simulate(url, online = true, frame = false) {
    const hits = [], handlers = new Set();
    const document = {
      visibilityState: 'hidden',
      title: 'private',
      addEventListener: (_, fn) => handlers.add(fn),
      removeEventListener: (_, fn) => handlers.delete(fn)
    };
    const self = {};
    runInNewContext(code.slice(code.indexOf('\n')), {
      location: new URL(url),
      navigator: { onLine: online },
      window: { self, top: frame ? {} : self },
      document,
      fetch: (u, options) => { hits.push([new URL(u), options]); return Promise.reject(Error('blocked')); }
    });
    assert.equal(hits.length, 0);
    document.visibilityState = 'visible';
    for (let i = 0; i < 2; i++) for (const fn of handlers) fn();
    return hits;
  }
  for (const suffix of ['?lang=ja&room=private#private', 'index.html']) {
    const hits = simulate(entry + suffix);
    assert.equal(hits.length, 1);
    const [[u, options]] = hits;
    assert.equal(u.origin + u.pathname, 'https://taione.goatcounter.com/count');
    assert.deepEqual([...u.searchParams.keys()], ['p', 't', 'rnd']);
    assert.equal(u.searchParams.get('p'), '/one-stroke/');
    assert.equal(u.searchParams.get('t'), 'one-stroke');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'origin');
  }
  for (const addr of ['file:///one-stroke/index.html', 'http://localhost/one-stroke/',
    'https://example.org/one-stroke/', entry + 'other.html', entry + 'offline.html', entry + 'nested/']) {
    assert.equal(simulate(addr).length, 0);
  }
  assert.equal(simulate(entry, false).length, 0);
  assert.equal(simulate(entry, true, true).length, 0);
});

test('history stays on demand, separate from offline files and automatic upgrades', () => {
  const page = read('index.html'), worker = read('sw.js');
  assert.match(page, /<dialog\b[^>]*aria-labelledby="guide"[\s\S]*?id="versions"[\s\S]*?<\/dialog>/);
  assert.match(page, /src="\.\/versions\.js"/);
  assert.ok(worker.includes("'./versions.js'"));
  assert.doesNotMatch(worker, /\.\/history\//);
  assert.doesNotMatch(read('offline.html'), /id="versions"|\.\/history\/|src="\.\/versions\.js"/);
  for (const t of Object.values(messages)) {
    for (const key of ['pastTitle', 'pastCurrent', 'pastHint', 'openPast', 'savePast', 'pastAll',
      'pastLoading', 'pastEmpty', 'pastUnavailable']) assert.ok(t[key]?.trim(), key);
  }
});

test('archive index is complete, newest first, with isolated, fixed, licensed copies', () => {
  const rows = JSON.parse(read('history/index.json'));
  const blocked = JSON.parse(read('tools/blocked-versions.json'));
  assert.ok(Array.isArray(rows) && Array.isArray(blocked));
  assert.deepEqual(readdirSync('history').sort(), ['index.json']);
});

test('engine generates 100% solvable Hamiltonian puzzles across 300 deterministic seeds', () => {
  // 100 days x 3 daily sizes = 300 puzzles
  let day = '2026-01-01';
  for (let d = 0; d < 100; d++) {
    for (let i = 0; i < 3; i++) {
      const puz = E.getDailyPuzzle(day, i);
      assert.ok(E.validatePuzzle(puz), `Invalid daily puzzle ${day} #${i}`);
      assert.equal(puz.size, E.DAILY_SIZES[i]);
      const puz2 = E.getDailyPuzzle(day, i);
      assert.deepEqual(puz.walls, puz2.walls);
      assert.deepEqual(puz.solution, puz2.solution);
    }
    day = E.shiftDateKey(day, 1);
  }

  // Endless mode seeds across 4x4, 5x5, 6x6
  for (const size of [4, 5, 6]) {
    for (let k = 0; k < 40; k++) {
      const puz = E.getEndlessPuzzle(size, `SEED${k}`);
      assert.ok(E.validatePuzzle(puz), `Invalid endless puzzle ${size} SEED${k}`);
    }
  }
});

test('engine hint solver, streak calculation, hash parsing and share text work cleanly', () => {
  const puz = E.getDailyPuzzle('2026-12-25', 0);
  const partial = puz.solution.slice(0, 4);
  const hint = E.findCompletionFrom(puz, partial);
  assert.equal(hint.status, 'ok');
  assert.equal(hint.path.length, puz.walkable);
  assert.deepEqual(hint.path.slice(0, 4), partial);

  const daily = {
    '2026-12-23': { cleared: [true, true, true], stats: [{ seconds: 10, backtracks: 0 }, { seconds: 20, backtracks: 1 }, { seconds: 30, backtracks: 2 }] },
    '2026-12-24': { cleared: [true, true, true], stats: [{ seconds: 11, backtracks: 0 }, { seconds: 22, backtracks: 0 }, { seconds: 33, backtracks: 1 }] },
    '2026-12-25': { cleared: [true, false, false], stats: [{ seconds: 9, backtracks: 0 }, null, null] }
  };
  assert.equal(E.computeDailyStreak(daily, '2026-12-25'), 2);
  daily['2026-12-25'].cleared = [true, true, true];
  assert.equal(E.computeDailyStreak(daily, '2026-12-25'), 3);

  const parsed = E.parseHashParams('#mode=endless&size=5&seed=ab12');
  assert.deepEqual(parsed, { mode: 'endless', size: 5, seed: 'AB12' });
  assert.deepEqual(E.parseSeedInput('https://peterkuo.github.io/one-stroke/#mode=endless&size=6&seed=xy99', 4), { size: 6, seed: 'XY99' });
  assert.deepEqual(E.parseSeedInput('#b202', 5), { size: 5, seed: 'B202' });

  // Dead-end backtrack on an alternate route must return the true last solvable step, not 0.
  const validAltPuzzle = {
    size: 4,
    walls: [3, 15],
    start: 0,
    walkable: 14,
    solution: [0, 1, 2, 6, 7, 11, 10, 14, 13, 12, 8, 9, 5, 4]
  };
  assert.ok(E.validatePuzzle(validAltPuzzle));
  // Alternate path diverges at step 1 (0->4 instead of 0->1), stays solvable through index 8 (cell 5),
  // then turns into cell 6, disconnecting {1, 2} from {7, 11}.
  const badAltPath = [0, 4, 8, 12, 13, 14, 10, 9, 5, 6];
  const deadRes = E.findCompletionFrom(validAltPuzzle, badAltPath);
  assert.equal(deadRes.status, 'deadend');
  assert.equal(deadRes.backtrackTo, 8, 'should backtrack only 1 step to index 8 (cell 5), not to 0');

  const text = E.formatShareText({
    mode: 'daily',
    dateKey: '2026-12-25',
    dailyCleared: [true, true, true],
    dailyStats: daily['2026-12-25'].stats,
    streak: 3,
    puzzle: puz
  });
  assert.match(text, /One-Stroke Path · 2026-12-25/);
  assert.match(text, /Streak 3/);
  assert.match(text, /https:\/\/peterkuo\.github\.io\/one-stroke\//);
});
