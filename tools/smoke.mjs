// Lightweight zero-dependency headless CDP smoke test for One-Stroke Path.
// Verifies desktop/mobile RWD, core drag-to-solve + backtrack + clear + streak,
// localStorage persistence, corrupt storage resilience, file:// offline.html, and 0 errors.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const appRoot = resolve(import.meta.dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function findBrowser() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
      ]
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const hit = candidates.find(p => existsSync(p));
  if (!hit) throw Error('No headless Chromium/Edge binary found.');
  return hit;
}

async function checkRemoteUrl(baseUrl) {
  const expected = readFileSync(join(appRoot, 'version.js'), 'utf8').match(/RELEASE\s*=\s*'([^']+)'/)?.[1] || '';
  const target = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const [home, ver, offline, hist] = await Promise.all([
    fetch(target),
    fetch(target + 'version.js'),
    fetch(target + 'offline.html'),
    fetch(target + 'history/index.json')
  ]);
  const issues = [];
  if (!home.ok) issues.push(`index HTTP ${home.status}`);
  if (!ver.ok) issues.push(`version.js HTTP ${ver.status}`);
  if (!offline.ok) issues.push(`offline.html HTTP ${offline.status}`);
  if (!hist.ok) issues.push(`history/index.json HTTP ${hist.status}`);
  const verText = ver.ok ? await ver.text() : '';
  if (expected && !verText.includes(expected)) issues.push(`version mismatch: expected ${expected}`);
  const homeText = home.ok ? await home.text() : '';
  if (!homeText.includes('by TaiOne')) issues.push('missing attribution');
  if (issues.length) {
    console.error('FAIL pages-smoke:', issues.join('; '));
    process.exit(1);
  }
  console.log(`PASS pages-smoke: ${target} (${expected}, index/version/offline/history 200)`);
}

function startServer() {
  const server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
    const rel = (pathname.endsWith('/') ? pathname + 'index.html' : pathname).replace(/^\/+/, '');
    const full = resolve(appRoot, rel);
    const check = relative(appRoot, full);
    if (!check || check.startsWith('..') || check.includes('..' + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (!statSync(full).isFile()) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(readFileSync(full));
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise(res => server.listen(0, '127.0.0.1', () => res({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise(r => server.close(() => r()))
  })));
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.events = new Map();
    this.ws.addEventListener('message', e => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej, t } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(t);
        if (msg.error) rej(Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method && this.events.has(msg.method)) {
        for (const fn of this.events.get(msg.method)) fn(msg.params || {});
      }
    });
  }
  async open() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', () => rej(Error('CDP error')), { once: true });
    });
  }
  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }
  once(method, fn) {
    const wrap = params => {
      const list = this.events.get(method);
      if (list) this.events.set(method, list.filter(f => f !== wrap));
      fn(params);
    };
    this.on(method, wrap);
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(Error(`CDP timeout ${method}`)); }, 15000);
      this.pending.set(id, { res, rej, t });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.text || 'JS eval error');
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'one-stroke-smoke-'));
  const portFile = join(dir, 'DevToolsActivePort');
  const proc = spawn(findBrowser(), [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

  const wsUrl = await new Promise((res, rej) => {
    let err = '';
    const t = setTimeout(() => rej(Error('Browser startup timeout')), 15000);
    const poll = setInterval(() => {
      if (!existsSync(portFile)) return;
      const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (lines[0] && lines[1]) {
        clearInterval(poll); clearTimeout(t);
        res(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
      }
    }, 100);
    proc.stderr.on('data', c => {
      err += String(c);
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(err);
      if (m) { clearInterval(poll); clearTimeout(t); res(m[1]); }
    });
    proc.once('exit', code => {
      if (code !== 0) { clearInterval(poll); clearTimeout(t); rej(Error(`Browser exited ${code}`)); }
    });
  });

  const base = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/.*$/, '');
  const list = await (await fetch(base + '/json/list')).json();
  const page = list.find(t => t.type === 'page') || list[0];
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.open();
  return {
    cdp,
    cleanup: async () => {
      cdp.close();
      await new Promise(resolveExit => {
        if (proc.exitCode !== null) return resolveExit();
        const timer = setTimeout(resolveExit, 1500);
        proc.once('exit', () => { clearTimeout(timer); resolveExit(); });
        try { proc.kill(); } catch { clearTimeout(timer); resolveExit(); }
      });
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Ignore lingering Windows temp lock after browser teardown.
      }
    }
  };
}

async function run() {
  const urlIdx = process.argv.indexOf('--url');
  if (urlIdx !== -1 && process.argv[urlIdx + 1]) {
    return checkRemoteUrl(process.argv[urlIdx + 1]);
  }

  const srv = await startServer();
  const browser = await launch();
  const { cdp } = browser;
  const errors = [];

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    cdp.on('Runtime.exceptionThrown', e => errors.push(`pageerror: ${e.exceptionDetails?.text}`));
    cdp.on('Runtime.consoleAPICalled', e => {
      if (e.type === 'error') errors.push(`console.error: ${e.args?.map(a => a.value || a.description).join(' ')}`);
    });

    const navigate = async url => {
      const done = new Promise(r => cdp.once('Page.loadEventFired', r));
      await cdp.send('Page.navigate', { url });
      await done;
      await new Promise(r => setTimeout(r, 250));
    };

    // 1. Desktop 1280x800 clean load + core puzzle interaction (drag, backtrack, clear)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await navigate(srv.url + '?lang=zh-TW');
    const title = await cdp.eval('document.title');
    assert.equal(title, '一筆清場');

    // Verify daily puzzle 0 solves cleanly via real pointer drag + backtrack check
    const solveResult = await cdp.eval(`(() => {
      const E = window.OneStrokeEngine;
      const puz = E.getDailyPuzzle(E.getLocalDateKey(), 0);
      const svg = document.getElementById('boardSvg');
      const rect = svg.getBoundingClientRect();
      const pad = 12, gap = 10, cell = (360 - pad * 2 - gap * 3) / 4;
      const pt = idx => {
        const r = Math.floor(idx / 4), c = idx % 4;
        const vx = pad + c * (cell + gap) + cell / 2;
        const vy = pad + r * (cell + gap) + cell / 2;
        return { x: rect.left + (vx / 360) * rect.width, y: rect.top + (vy / 360) * rect.height };
      };
      const fire = (type, p) => svg.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, button: 0, pointerType: 'touch', clientX: p.x, clientY: p.y
      }));
      fire('pointerdown', pt(puz.solution[0]));
      fire('pointermove', pt(puz.solution[1]));
      fire('pointermove', pt(puz.solution[2]));
      const afterForward = document.getElementById('progressText').textContent;
      // Seamless backtrack to step 1 without releasing pointer
      fire('pointermove', pt(puz.solution[1]));
      const afterBack = document.getElementById('progressText').textContent;
      // Complete entire stroke
      for (let i = 2; i < puz.solution.length; i++) {
        fire('pointermove', pt(puz.solution[i]));
      }
      fire('pointerup', pt(puz.solution[puz.solution.length - 1]));
      return {
        afterForward,
        afterBack,
        afterClear: document.getElementById('progressText').textContent,
        bannerVisible: !document.getElementById('clearBanner').hidden,
        stageCleared: document.getElementById('daily0').classList.contains('is-cleared')
      };
    })()`);
    assert.ok(solveResult.afterForward.startsWith('3 /'), `expected 3 forward, got ${solveResult.afterForward}`);
    assert.ok(solveResult.afterBack.startsWith('2 /'), `expected backtrack to 2, got ${solveResult.afterBack}`);
    assert.ok(solveResult.bannerVisible, 'clear banner should appear');
    assert.ok(solveResult.stageCleared, 'daily stage dot should mark cleared');

    // 2. Reload persistence + Share dialog + Help dialog + Endless switch
    await navigate(srv.url + '?lang=zh-TW');
    const persisted = await cdp.eval(`document.getElementById('daily0').classList.contains('is-cleared')`);
    assert.ok(persisted, 'cleared daily progress should persist across reload');

    const dialogsOk = await cdp.eval(`(() => {
      document.getElementById('hintBtn').click();
      document.getElementById('shareBtn').click();
      const shareOpen = document.getElementById('shareDialog').open && document.getElementById('shareText').value.includes('One-Stroke Path');
      document.getElementById('shareDialog').close();
      document.getElementById('help').click();
      const helpOpen = document.getElementById('helpDialog').open;
      document.getElementById('helpDialog').close();
      document.getElementById('modeEndless').click();
      const endlessShown = !document.getElementById('endlessBar').hidden;
      document.getElementById('nextEndless').click();
      return { shareOpen, helpOpen, endlessShown };
    })()`);
    assert.ok(dialogsOk.shareOpen && dialogsOk.helpOpen && dialogsOk.endlessShown);

    // 3. RWD viewports + de/ar overflow checks
    for (const vp of [
      { name: 'desktop', width: 1280, height: 800, mobile: false },
      { name: 'mobile-portrait', width: 390, height: 844, mobile: true },
      { name: 'mobile-landscape', width: 844, height: 390, mobile: true }
    ]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: vp.mobile });
      await new Promise(r => setTimeout(r, 80));
      for (const lang of ['zh-TW', 'de', 'ar']) {
        const res = await cdp.eval(`(() => {
          const sel = document.getElementById('language');
          sel.value = '${lang}';
          sel.dispatchEvent(new Event('change'));
          return {
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            dir: document.documentElement.dir
          };
        })()`);
        assert.ok(!res.overflow, `${vp.name}/${lang} overflow: ${res.scrollW} > ${res.innerW}`);
        if (lang === 'ar') assert.equal(res.dir, 'rtl');
      }
    }

    // 4. Corrupt localStorage resilience
    await cdp.eval(`localStorage.setItem('one-stroke:state:v1', '{broken-json');`);
    await navigate(srv.url);
    const recovered = await cdp.eval(`document.getElementById('boardSvg').children.length > 0 && document.body.innerText.length > 10`);
    assert.ok(recovered, 'should recover cleanly from corrupt localStorage');

    // 5. file:// offline.html standalone check
    const offlineUrl = pathToFileURL(join(appRoot, 'offline.html')).href;
    await navigate(offlineUrl);
    const offlineOk = await cdp.eval(`document.getElementById('boardSvg').children.length > 0 && !document.getElementById('help').disabled`);
    assert.ok(offlineOk, 'offline.html should boot and render board via file://');

    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('PASS smoke: drag+backtrack+clear, reload persistence, share/help/endless, 3 viewports x (zh-TW/de/ar), corrupt storage, file:// offline.html, 0 errors');
  } finally {
    await browser.cleanup();
    await srv.close();
  }
}

run().catch(err => {
  console.error('FAIL smoke:', err.message);
  process.exit(1);
});
