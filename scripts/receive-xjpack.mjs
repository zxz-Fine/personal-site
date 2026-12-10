// 局域网扫码上传并自动导入行迹包（.xjpack）工具（零额外依赖）
// 用法：node scripts/receive-xjpack.mjs [--port 4399] [--no-open]
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { qrSvg, qrTerminal } from './lib/qr.mjs';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const INBOX = path.join(ROOT, '.local-imports');
const IMPORTER = path.join(ROOT, 'scripts', 'import-xjpack.mjs');
const TOKEN = crypto.randomBytes(4).toString('hex');
const NO_OPEN = process.argv.includes('--no-open');
const portIdx = process.argv.indexOf('--port');
const PREF_PORT = portIdx > -1 ? Number(process.argv[portIdx + 1]) || 4399 : 4399;

const state = {
  phase: 'waiting', // waiting | receiving | importing | done | error
  message: '等待手机扫码并选择 .xjpack 文件…',
  lastFile: '',
  output: '',
  updatedAt: Date.now(),
};

const setState = (phase, message, extra = {}) => {
  Object.assign(state, { phase, message, updatedAt: Date.now(), ...extra });
  console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${message}`);
};

const listLanIps = () => {
  const virtualRe = /vEthernet|WSL|Docker|VMware|VirtualBox|Hyper-V|Loopback|Tailscale|ZeroTier|Clash|Mihomo|Meta|sing-box|utun|tun/i;
  const rank = (name, addr) => {
    let score = 0;
    if (/wi-?fi|wlan|无线/i.test(name)) score += 30;
    else if (/ethernet|以太网|en0/i.test(name)) score += 20;
    if (addr.startsWith('192.168.')) score += 20;
    else if (addr.startsWith('10.')) score += 10;
    if (virtualRe.test(name)) score -= 50;
    return score;
  };
  const found = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) found.push({ name, address: a.address, score: rank(name, a.address) });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.length > 0 ? found : [{ name: 'localhost', address: '127.0.0.1', score: 0 }];
};

const runImport = async (filePath, isReal) => {
  const args = [IMPORTER, filePath, ...(isReal ? ['--real'] : [])];
  const { stdout, stderr } = await run(process.execPath, args, { cwd: ROOT, maxBuffer: 4 * 1024 * 1024 });
  return [stdout, stderr].filter(Boolean).join('\n').trim();
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const renderQrPage = (ips, port, activeIp) => {
  const url = `http://${activeIp}:${port}/?t=${TOKEN}`;
  const svg = qrSvg(url, 260);
  const ipButtons = ips
    .map((x) => `<a class="ip-btn${x.address === activeIp ? ' is-active' : ''}" href="/qr?ip=${encodeURIComponent(x.address)}">${esc(x.address)}<span>${esc(x.name)}</span></a>`)
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>局域网扫码导入足迹 · Fine</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{min-height:100vh;display:grid;place-items:center;padding:24px;background:#ece5d8;color:#2b2926;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
  .card{width:min(540px,100%);background:#f6f1e7;border:1px solid #2b2926;padding:28px 32px}
  .kicker{font:11px/1 ui-monospace,Consolas,monospace;letter-spacing:.12em;color:#8f1b1b;margin-bottom:8px}
  h1{font-size:26px;font-weight:500;margin-bottom:6px}
  .sub{color:#5c554c;font-size:13px;margin-bottom:20px}
  .qr-wrap{display:flex;flex-direction:column;align-items:center;gap:12px;padding:20px;background:#fff;border:1px solid #2b2926;margin-bottom:18px}
  .url{font:12px/1.4 ui-monospace,Consolas,monospace;color:#5c554c;word-break:break-all;text-align:center}
  .ips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px}
  .ip-btn{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid rgba(43,41,38,.35);color:#5c554c;text-decoration:none;font:12px ui-monospace,Consolas,monospace}
  .ip-btn span{font-family:sans-serif;font-size:11px;opacity:.75}
  .ip-btn.is-active,.ip-btn:hover{border-color:#8f1b1b;color:#8f1b1b}
  .status{padding:12px 14px;border:1px solid #2b2926;background:#ece5d8;font-size:13px}
  .status[data-phase="done"]{border-color:#2c6e49;color:#1b4332}
  .status[data-phase="error"]{border-color:#8f1b1b;color:#8f1b1b}
  pre{margin-top:8px;white-space:pre-wrap;font:12px/1.5 ui-monospace,Consolas,monospace;color:#5c554c}
  .tip{margin-top:14px;font-size:12px;color:#7b7266}
</style></head><body>
<div class="card">
  <div class="kicker">LAN FOOTPRINTS RECEIVER</div>
  <h1>手机扫码上传行迹包</h1>
  <p class="sub">手机与电脑连接同一 Wi-Fi，扫码后选择 <code>.xjpack</code> 文件即可自动传输并解包导入。</p>
  <div class="qr-wrap">${svg}<div class="url">${esc(url)}</div></div>
  ${ips.length > 1 ? `<div class="ips">${ipButtons}</div>` : ''}
  <div class="status" id="st" data-phase="${esc(state.phase)}"><div id="msg">${esc(state.message)}</div><pre id="out" hidden></pre></div>
  <p class="tip">提示：如手机打不开，请在上方切换本机实际 Wi-Fi 网卡 IP，或在 Windows 防火墙弹窗点击“允许专用网络”。关闭终端窗口即可结束服务。</p>
</div>
<script>
  const st=document.getElementById('st'),msg=document.getElementById('msg'),out=document.getElementById('out');
  setInterval(async()=>{try{const r=await fetch('/status');if(!r.ok)return;const d=await r.json();st.dataset.phase=d.phase;msg.textContent=d.message;if(d.output){out.hidden=false;out.textContent=d.output;}}catch{}},1000);
</script></body></html>`;
};

const renderPhonePage = () => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><title>上传行迹包 · Fine</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{min-height:100vh;padding:24px 18px;background:#ece5d8;color:#2b2926;font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
  .box{max-width:460px;margin:0 auto;background:#f6f1e7;border:1px solid #2b2926;padding:24px 20px}
  .kicker{font:11px/1 ui-monospace,Consolas,monospace;letter-spacing:.12em;color:#8f1b1b;margin-bottom:8px}
  h1{font-size:22px;font-weight:500;margin-bottom:6px}
  .desc{font-size:13px;color:#5c554c;margin-bottom:20px}
  .pick{display:block;width:100%;padding:26px 14px;border:1px dashed #2b2926;background:#ece5d8;text-align:center;cursor:pointer;margin-bottom:14px}
  .pick strong{display:block;font-size:15px;margin-bottom:4px}
  .pick span{font-size:12px;color:#7b7266;word-break:break-all}
  input[type=file]{display:none}
  .opt{display:flex;align-items:center;gap:8px;font-size:13px;color:#5c554c;margin-bottom:16px}
  .btn{width:100%;padding:13px;border:1px solid #2b2926;background:#2b2926;color:#f6f1e7;font-size:15px;cursor:pointer}
  .btn:disabled{opacity:.45;cursor:not-allowed}
  .bar-wrap{height:4px;background:rgba(43,41,38,.18);margin:16px 0 8px;display:none}
  .bar{height:100%;width:0;background:#8f1b1b;transition:width 120ms linear}
  .log{font-size:13px;color:#5c554c;white-space:pre-wrap;word-break:break-word;margin-top:8px}
  .log.ok{color:#1b4332}.log.err{color:#8f1b1b}
  .wx-tip{display:none;padding:10px 12px;margin-bottom:14px;border:1px solid #8f1b1b;background:rgba(143,27,27,.07);color:#8f1b1b;font-size:12px}
  .alt-pick{display:block;text-align:center;margin-top:10px;font-size:12px;color:#7b7266;text-decoration:underline;cursor:pointer}
</style></head><body>
<div class="box">
  <div class="kicker">FINE · FOOTPRINTS UPLOAD</div>
  <h1>上传行迹数据包</h1>
  <p class="desc">选择行迹 App 导出的 <code>.xjpack</code> 文件，上传后电脑端会自动解包并更新足迹地图。</p>
  <div class="wx-tip" id="wx-tip">检测到当前在微信内打开：若无法选择文件，请点右上角「···」选择「在浏览器打开」。</div>
  <label class="pick"><input id="file" type="file" accept=".xjpack,.zip,application/zip,application/x-zip-compressed,application/octet-stream"><strong id="fname">点击选择 .xjpack 文件</strong><span id="fsize">将直接调起系统「文件管理」</span></label>
  <label class="opt"><input id="real" type="checkbox" checked><span>导入为本地真实足迹数据（--real，不提交 Git）</span></label>
  <button id="go" class="btn" disabled>开始上传并导入</button>
  <label class="alt-pick"><input id="file-alt" type="file" accept="application/octet-stream">如果文件列表里看不到 .xjpack，点此切换通用文件选择</label>
  <div class="bar-wrap" id="bw"><div class="bar" id="bar"></div></div>
  <div class="log" id="log"></div>
</div>
<script>
  const fileEl=document.getElementById('file'),fileAlt=document.getElementById('file-alt'),fname=document.getElementById('fname'),fsize=document.getElementById('fsize'),realEl=document.getElementById('real'),go=document.getElementById('go'),bw=document.getElementById('bw'),bar=document.getElementById('bar'),log=document.getElementById('log');
  if(/MicroMessenger/i.test(navigator.userAgent))document.getElementById('wx-tip').style.display='block';
  const token=new URLSearchParams(location.search).get('t')||'';
  let chosen=null;
  const onPick=(el)=>{chosen=el.files&&el.files[0];if(!chosen)return;fname.textContent=chosen.name;fsize.textContent=(chosen.size/1048576).toFixed(2)+' MB';go.disabled=false;log.textContent='';log.className='log';};
  fileEl.addEventListener('change',()=>onPick(fileEl));
  fileAlt.addEventListener('change',()=>onPick(fileAlt));
  go.addEventListener('click',()=>{
    if(!chosen)return;
    go.disabled=true;bw.style.display='block';bar.style.width='0%';log.className='log';log.textContent='正在上传到电脑…';
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/upload?t='+encodeURIComponent(token)+'&name='+encodeURIComponent(chosen.name)+'&real='+(realEl.checked?'1':'0'));
    xhr.upload.onprogress=(e)=>{if(e.lengthComputable){const p=Math.round((e.loaded/e.total)*100);bar.style.width=p+'%';log.textContent=p<100?'正在上传：'+p+'%':'上传完成，电脑正在解包导入足迹…';}};
    xhr.onload=()=>{go.disabled=false;if(xhr.status===200){bar.style.width='100%';log.className='log ok';log.textContent='导入成功！\\n'+xhr.responseText;}else{log.className='log err';log.textContent='失败（'+xhr.status+'）：'+xhr.responseText;}};
    xhr.onerror=()=>{go.disabled=false;log.className='log err';log.textContent='网络中断，请确认手机和电脑仍在同一 Wi-Fi 下。';};
    xhr.send(chosen);
  });
</script></body></html>`;

const isLocalReq = (req) => {
  const ip = req.socket.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
};

const openBrowser = (url) => {
  if (NO_OPEN) return;
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
};

const ips = listLanIps();
let boundPort = PREF_PORT;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', 'http://localhost');

  if (req.method === 'GET' && u.pathname === '/qr') {
    if (!isLocalReq(req)) { res.writeHead(403).end('Localhost only'); return; }
    const wanted = u.searchParams.get('ip');
    const activeIp = ips.some((x) => x.address === wanted) ? wanted : ips[0].address;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderQrPage(ips, boundPort, activeIp));
    return;
  }

  if (req.method === 'GET' && u.pathname === '/status') {
    if (!isLocalReq(req)) { res.writeHead(403).end('Localhost only'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(state));
    return;
  }

  if (u.searchParams.get('t') !== TOKEN) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('口令无效，请重新扫描电脑端二维码。');
    return;
  }

  if (req.method === 'GET' && u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderPhonePage());
    return;
  }

  if (req.method === 'POST' && u.pathname === '/upload') {
    try {
      await mkdir(INBOX, { recursive: true });
      const rawName = path.basename(u.searchParams.get('name') || `import-${Date.now()}.xjpack`).replace(/[^\w.\-\u4e00-\u9fff]/g, '_');
      const fileName = rawName.toLowerCase().endsWith('.xjpack') || rawName.toLowerCase().endsWith('.zip') ? rawName : `${rawName}.xjpack`;
      const dest = path.join(INBOX, `${Date.now()}-${fileName}`);
      const isReal = u.searchParams.get('real') !== '0';

      setState('receiving', `正在接收文件：${fileName}…`, { lastFile: dest, output: '' });
      let received = 0;
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(dest);
        req.on('data', (chunk) => { received += chunk.length; });
        req.on('error', reject);
        ws.on('error', reject);
        ws.on('finish', resolve);
        req.pipe(ws);
      });

      const mb = (received / 1048576).toFixed(2);
      setState('importing', `已接收 ${fileName}（${mb} MB），正在自动解包导入…`);
      const out = await runImport(dest, isReal);
      setState('done', `导入完成！已保存到 ${path.relative(ROOT, dest)}`, { output: out });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(out || '导入成功');
    } catch (err) {
      const detail = err?.stderr || err?.message || String(err);
      setState('error', `导入失败：${detail}`, { output: detail });
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end(detail);
    }
    return;
  }

  res.writeHead(404).end('Not Found');
});

const start = (port) => {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port !== 0) start(0);
    else { console.error(err); process.exit(1); }
  });
  server.listen(port, '0.0.0.0', () => {
    boundPort = server.address().port;
    const phoneUrl = `http://${ips[0].address}:${boundPort}/?t=${TOKEN}`;
    const pcQrUrl = `http://127.0.0.1:${boundPort}/qr`;
    console.log('\n==================================================');
    console.log('  Fine · 足迹数据包局域网扫码接收服务已启动');
    console.log('==================================================\n');
    console.log(qrTerminal(phoneUrl));
    console.log(`\n  手机扫码地址：${phoneUrl}`);
    console.log(`  电脑二维码页：${pcQrUrl}`);
    console.log(`  文件暂存目录：${INBOX}`);
    console.log('  按 Ctrl+C 或直接关闭窗口即可停止服务。\n');
    openBrowser(pcQrUrl);
  });
};

start(PREF_PORT);
