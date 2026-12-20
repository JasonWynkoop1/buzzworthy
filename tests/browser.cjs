// npm install --no-save playwright; use PLAYWRIGHT_CHROMIUM_EXECUTABLE for a system Chromium.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const WebTransport = `
window.supabase = { createClient: () => ({
  channel(name) {
    const transport = new BroadcastChannel(name);
    const callbacks = new Map();
    transport.onmessage = ({data}) => callbacks.get(data.event)?.(data);
    return {
      on(_tag, {event}, fn) { callbacks.set(event, fn); return this; },
      subscribe(fn) { queueMicrotask(() => fn('SUBSCRIBED')); return this; },
      async send(packet) { transport.postMessage(packet); return 'ok'; },
      close() { transport.close(); },
    };
  },
  removeChannel(ch) { ch.close(); }
}) };
`;
const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.mp3':'audio/mpeg','.woff2':'font/woff2' };
async function webServer() {
  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    const file = url.pathname === '/' ? 'index.html' : url.pathname === '/play' ? 'play.html' : url.pathname.slice(1);
    if (file.includes('..')) return res.writeHead(400).end();
    try { const body = await fs.readFile(path.join(root,'web',file)); res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}).end(body); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return server;
}
async function freePort() {
  const s = http.createServer();
  await new Promise(r=>s.listen(0,'127.0.0.1',r));
  const p = s.address().port;
  await new Promise(r=>s.close(r));
  return p;
}
async function localServer() {
  const port=await freePort(), base='http://127.0.0.1:'+port;
  const server=spawn(process.execPath,['offline/server.js'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:'ignore'});
  for (let n=0;n<40;n++) {
    if ((await fetch(base+'/api/info').catch(()=>null))?.ok) return {server,base};
    await new Promise(r=>setTimeout(r,100));
  }
  server.kill(); throw new Error('Offline server failed to start');
}
async function exercise(browser, base, cloud) {
  const label = cloud ? 'Web (isolated realtime test double)' : 'Offline (real local HTTP/SSE)';
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(8000);
  const errors=[];
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  // Keep every test isolated from the live game, archive and font services.
  await ctx.route('**/*',r=>{
    const url=new URL(r.request().url());
    if (url.origin===base) return r.continue();
    if (url.pathname.includes('supabase-js')) return r.fulfill({contentType:'text/javascript',body:WebTransport});
    if (url.pathname.endsWith('/qrcode.js')) return r.fulfill({path:path.join(root,'offline/public/vendor/qrcode.js'),contentType:'text/javascript'});
    return r.abort();
  });
  async function join(name, host=false) {
    const page=await ctx.newPage(); await page.setViewportSize({width:390,height:844});
    // Clear the previous synthetic phone identity before the page script can auto-join.
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('bw-test-initialized')) {
        localStorage.clear();
        sessionStorage.setItem('bw-test-initialized','yes');
      }
    });
    await page.goto(base+'/play?room='+code);
    await page.locator('#name').fill(name);
    await page.locator(host?'#hostbtn':'#joinbtn').click();
    await page.getByText(host?"YOU'RE THE HOST":"YOU'RE IN!",{exact:true}).waitFor();
    return page;
  }
  const tv=await ctx.newPage();
  await tv.goto(base,{waitUntil:'domcontentloaded'});
  await tv.locator('.codetiles').waitFor();
  const code=(await tv.locator('.codetiles').textContent()).replace(/\s/g,'');
  assert.match(code,/^[A-Z]{4}$/);
  const p=await join('Tester');
  const playerIdentity=await p.evaluate(code=>localStorage.getItem('bw-pid-'+code),code);
  const host=await join('Host',true);
  const extra=await join('Spare');
  host.once('dialog',dialog=>dialog.accept());
  await host.getByRole('button',{name:/Spare/}).click();
  await extra.getByText(/removed from the game/).waitFor();
  await extra.close();
  await tv.locator('#roster').getByText('Tester',{exact:false}).waitFor();
  await host.locator('[data-act="toggleEasy"]').click();
  await host.locator('[data-act="previewBoard"]').click();
  await host.locator('[data-act="swapCategory"]').first().waitFor();
  await host.locator('[data-act="start"]').click();
  await host.locator('[data-pick="0,0"]').waitFor();
  assert.equal(await host.locator('[data-pick]').count(),30);
  assert.equal(await host.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await host.locator('[data-pick="0,0"]').click();
  await p.getByText(/buzzers unlock/i).waitFor();
  await host.getByRole('button',{name:'Open buzzers'}).click();
  await p.locator('#buzz.live').dispatchEvent('pointerdown');
  await p.getByText('Say your answer out loud.').waitFor();
  await host.locator('[data-judge="1"]').click();
  await p.getByText('The answer was',{exact:true}).waitFor();
  await host.locator('[data-act="advance"]').click();
  await p.evaluate(({code,playerIdentity})=>{
    localStorage.setItem('bw-pid-'+code,playerIdentity);
    localStorage.setItem('bw-host-'+code,'');
    localStorage.setItem('bw-name','Tester');
  },{code,playerIdentity});
  await p.reload();
  await p.locator('#top').getByText('Tester',{exact:false}).waitFor();
  assert.equal(await p.locator('#top').getByText('$200',{exact:true}).count(),1);
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log('PASS: '+label+' TV + phone host, easy board, pick, spoken buzz and scoring');
}
(async()=>{
  const web=await webServer();
  let browser, offline;
  try {
    offline=await localServer();
    browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
    await exercise(browser,'http://127.0.0.1:'+web.address().port,true);
    await exercise(browser,offline.base,false);
    const page=await browser.newPage();
    await page.route('**/*',r=>{
      if (r.request().url().endsWith('/api/create')) return r.fulfill({status:503,contentType:'application/json',body:'{"error":"unavailable"}'});
      if (r.request().url().startsWith(offline.base)) return r.continue();
      return r.abort();
    });
    await page.goto(offline.base);
    await page.getByRole('alert').filter({hasText:/could not create/i}).waitFor();
    await page.unroute('**/*');
    await page.getByRole('button',{name:'Try again'}).click();
    await page.locator('.codetiles').waitFor();
    console.log('PASS: a failed room setup offers a working retry');
  } finally { if(browser) await browser.close(); web.close(); offline?.server.kill(); }
})().catch(e=>{console.error(e);process.exitCode=1});
