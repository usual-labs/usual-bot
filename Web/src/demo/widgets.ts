/**
 * Port of HermesKit/Stores/Demo+Widget.swift and Demo.swift's `chart()`: the demo's two inline
 * widgets (Ops's disk bars, Atlas's pricing) and Ops's CPU chart, drawn in this browser when first
 * asked for. All made up.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import { chartPath, diskPath, pricingPath } from '@/demo/chatScenes'

/** Talks back both ways a widget can: `window.hermes.send` for the button, which shows whether the prompt went, and `data-hermes-send` for "Check again". */
export function diskPage(db1: number, note: string | null): string {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  .row{display:flex;align-items:center;gap:10px;margin:6px 0;cursor:pointer;border:0;
    background:none;color:inherit;font:inherit;padding:0;width:100%;text-align:left}
  .name{width:52px;font-weight:600;white-space:nowrap}
  .bar{flex:1;height:14px;border-radius:7px;background:var(--border);overflow:hidden}
  .fill{height:100%;border-radius:7px;background:var(--accent)}
  .hot .fill{background:#e5484d}
  .pct{width:40px;text-align:right;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
  #detail{margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--card);
    border:1px solid var(--border);color:var(--muted-foreground)}
  .actions{display:flex;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap}
  .actions button{font:inherit;border-radius:8px;padding:5px 10px;cursor:pointer;
    border:1px solid var(--border);background:var(--card);color:var(--foreground)}
  .actions a{color:var(--accent);cursor:pointer}
  #status{color:var(--muted-foreground)}
</style></head>
<body>
<div id="rows"></div>
<div id="detail">${note ?? 'Tap a server.'}</div>
<div class="actions">
  ${db1 > 70 ? '<button id="clean">Clear old logs on db-1</button>' : ''}
  <a role="button" data-hermes-send="Check disk use on each server again and update the widget.">Check again</a>
  <span id="status" role="status"></span>
</div>
<script>
const servers = [
  {name:"web-1", used:41, top:"/var/log 6 GB · /srv/app 4 GB · /home 2 GB"},
  {name:"web-2", used:38, top:"/srv/app 4 GB · /var/log 3 GB · /tmp 1 GB"},
  {name:"db-1", used:${db1}, top:"/var/lib/postgres 61 GB · /var/backups 22 GB · /var/log ${db1 > 70 ? 9 : 2} GB"},
];
const rows = document.getElementById("rows");
for (const s of servers) {
  const row = document.createElement("button");
  row.className = "row" + (s.used > 70 ? " hot" : "");
  row.innerHTML = \`<span class="name">\${s.name}</span><span class="bar"><span class="fill"
    style="display:block;width:\${s.used}%"></span></span><span class="pct">\${s.used}%</span>\`;
  row.setAttribute("aria-label", \`\${s.name}, \${s.used} percent full\`);
  row.onclick = () => document.getElementById("detail").textContent = \`\${s.name}: \${s.top}\`;
  rows.appendChild(row);
}
const status = document.getElementById("status");
const clean = document.getElementById("clean");
if (!window.hermes || !window.hermes.canSend) {
  document.querySelector(".actions").hidden = true;
} else if (clean) {
  clean.onclick = async () => {
    clean.disabled = true;
    status.textContent = "Sending…";
    const ack = await window.hermes.send("Clear logs older than two weeks on db-1, then update this widget.");
    status.textContent = ack.ok ? "Sent. Ops is on it." : "Not sent. " + (ack.message || ack.error);
    if (!ack.ok) clean.disabled = false;
  };
}
</script>
</body></html>`
}

const pricingPage = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  .box{width:300px;max-width:100%}
  label{display:flex;justify-content:space-between;color:var(--muted-foreground)}
  input{width:100%;accent-color:var(--accent);margin:6px 0 10px}
  table{width:100%;border-collapse:collapse}
  td{padding:6px 0;border-top:1px solid var(--border)}
  td:last-child{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
</style></head>
<body><div class="box">
<label for="seats"><span>Team size</span><span id="count"></span></label>
<input id="seats" type="range" min="1" max="40" value="12">
<table id="prices"></table>
</div>
<script>
const plans = [["Tallyhouse", s => 12 * s], ["Brightdesk", s => 15 * s], ["Pinwheel", s => s <= 3 ? 0 : 9 * s]];
const seats = document.getElementById("seats");
function show() {
  const n = Number(seats.value);
  document.getElementById("count").textContent = n + (n === 1 ? " seat" : " seats");
  document.getElementById("prices").innerHTML = plans
    .map(([name, cost]) => \`<tr><td>\${name}</td><td>$\${cost(n)} a month</td></tr>\`).join("");
}
seats.oninput = show;
show();
</script>
</body></html>`

/** Ops's CPU chart: hourly bars over twelve hours. */
async function chart(): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 640
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = 'rgb(250, 250, 252)'
  context.fillRect(0, 0, 1200, 640)
  context.fillStyle = 'rgb(224, 227, 232)'
  for (let line = 1; line <= 4; line++) context.fillRect(80, 640 - (60 + line * 120) - 2, 1060, 2)
  const load = [22, 18, 16, 61, 34, 19, 17, 21, 28, 35, 38, 31]
  load.forEach((percent, hour) => {
    context.fillStyle = percent > 50 ? 'rgb(242, 140, 51)' : 'rgb(110, 122, 255)'
    const height = Math.trunc((percent / 70) * 480)
    // Core Graphics counts up from the bottom.
    context.fillRect(110 + hour * 86, 640 - 60 - height, 54, height)
  })
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

const page = (html: string) => async () => new Blob([html], { type: 'text/html' })

/** Whether Ops cleared db-1's logs from the widget: the page it shows next has room to spare. */
let diskCleared = false

export function clearDemoDisk() {
  diskCleared = true
}

registerDemoFile(diskPath, async () =>
  page(diskCleared ? diskPage(63, 'Cleared 14 GB of logs older than two weeks on db-1.') : diskPage(78, null))()
)
registerDemoFile(pricingPath, page(pricingPage))
registerDemoFile(chartPath, chart)
