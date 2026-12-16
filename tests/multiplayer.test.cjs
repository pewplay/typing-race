// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// typing-race online relay, finto Firebase semantica RTDB vera, diretto off.
// Due gare complete (Short) + rivincita doppio consenso (ospite accetta per
// primo) giocata fino in fondo, velocità invertite nella seconda gara.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('typing-race:', JSON.stringify({ len: 0, level: 1, muted: true })); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(1500);

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    name: document.getElementById('ov-name').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
    result: document.getElementById('result').textContent,
    passage: document.getElementById('text').textContent,
    countdown: document.getElementById('countdown').textContent,
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
    p0: window.__pewplayNetProbes ? window.__pewplayNetProbes.p0() : null,
    p1: window.__pewplayNetProbes ? window.__pewplayNetProbes.p1() : null,
  }));
  console.log('join HOST', JSON.stringify(await dom(host)));
  console.log('join GUEST', JSON.stringify(await dom(guest)));
  console.log('errors at join', errCount); logs.slice(0, 5).forEach(l => console.log(l));

  async function waitGo(p, label) {
    let sawCount = false;
    for (let i = 0; i < 150; i++) {
      const d = await dom(p);
      if (/^[321]$/.test(d.countdown)) sawCount = true;
      if (sawCount && d.countdown === 'GO!') return d;
      await sleep(100);
    }
    throw new Error(label + ' never GO: ' + JSON.stringify(await dom(p)));
  }

  async function playRace(label, hostDelay, guestDelay) {
    const [dh, dg] = await Promise.all([waitGo(host, label + ' host'), waitGo(guest, label + ' guest')]);
    console.log(label, 'GO sameText', dh.passage === dg.passage, 'len', dh.passage.length, 'errors', errCount);
    let maxRivalH = 0, maxRivalG = 0, sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const [a, b] = await Promise.all([dom(host), dom(guest)]).catch(() => [null, null]);
        if (a && a.p1) maxRivalH = Math.max(maxRivalH, a.p1[0]);
        if (b && b.p0) maxRivalG = Math.max(maxRivalG, b.p0[0]);
        await sleep(150);
      }
    })();
    const t0 = Date.now();
    await Promise.all([
      host.keyboard.type(dh.passage, { delay: hostDelay }),
      guest.keyboard.type(dg.passage, { delay: guestDelay }),
    ]);
    let end = null;
    for (let i = 0; i < 100 && !end; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.overlay && g.overlay && /win|tie/.test(h.name) && /win|tie/.test(g.name)) end = { h, g };
      else await sleep(200);
    }
    sampling = false; await sampler;
    if (!end) { console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest))); return null; }
    console.log(label, 'finished in', ((Date.now() - t0) / 1000).toFixed(1), 's HOST', end.h.name, '|', end.h.text, '|', end.h.primary,
      ' GUEST', end.g.name, '|', end.g.text, '|', end.g.primary,
      'maxRivalSeen host', Math.round(maxRivalH), 'guest', Math.round(maxRivalG), 'errors', errCount);
    end.maxRivalH = maxRivalH; end.maxRivalG = maxRivalG; end.sameText = dh.passage === dg.passage;
    return end;
  }

  const end1 = await playRace('race1', 12, 32);

  let rematchStarted = false, end2 = null;
  if (end1) {
    await guest.click('#ov-primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.primary);
    await host.click('#ov-primary');
    for (let i = 0; i < 50 && !rematchStarted; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      rematchStarted = !h.overlay && !g.overlay;
      if (!rematchStarted) await sleep(200);
    }
    console.log('rematch started:', rematchStarted, 'errors', errCount);
    if (rematchStarted) end2 = await playRace('race2', 32, 12);
  }

  const mirrored = e => {
    if (!e) return false;
    const parse = t => {
      const m = t.match(/You: ([\d.]+)s · (\d+) WPM · (\d+)% accuracy\. Rival: ([\d.]+)s · (\d+) WPM · (\d+)% accuracy\./);
      return m ? m.slice(1) : null;
    };
    const h = parse(e.h.text), g = parse(e.g.text);
    return !!(h && g && h[0] === g[3] && h[3] === g[0] && h[1] === g[4] && h[4] === g[1]
      && ((/You win/.test(e.h.name) && /rival wins/.test(e.g.name)) || (/rival wins/.test(e.h.name) && /You win/.test(e.g.name)))
      && e.sameText && e.maxRivalH > 20 && e.maxRivalG > 20);
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(end1 && end2 && rematchStarted && mirrored(end1) && mirrored(end2)
    && statsH && statsG && statsH.direct === false && statsG.direct === false);
  console.log('complete:', ok, 'mirrored1', mirrored(end1), 'mirrored2', mirrored(end2));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
