/** The pages of the demo's artifacts, written the way the plugin's guide tells a Bot to (`Integrations/usual-bot/skills/artifacts`). */

/** A page and the SQL it says, which the demo answers without a database (`artifacts.ts`). */
const page = (style: string, body: string, script: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
button,input{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.quiet{color:var(--muted-foreground)}
${style}
</style></head><body>
${body}
<p id="note" class="quiet" role="status"></p>
<script>
const $ = (id) => document.getElementById(id);
function made(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
async function change(sql, params) {
  try { await artifact.run(sql, params); $("note").textContent = ""; } catch (error) { $("note").textContent = error.message; }
  await load();
}
${script}
artifact.onChange(load);
load();
</script>
</body></html>`

export const boardSQL = {
  read: 'SELECT id, title, note, place FROM cards ORDER BY id',
  move: 'UPDATE cards SET place = ? WHERE id = ?'
}

/** What the board's button sends, which Atlas has an answer to (`artifacts.ts`). */
export const boardAsk = 'What should we do next?'

export const boardPage = page(
  `#board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
h2{display:flex;justify-content:space-between;margin:0 2px 10px;font-size:13px}
h2 span{font-weight:400}
.card{display:block;width:100%;margin-bottom:8px;padding:10px 11px;text-align:left;cursor:pointer;background:var(--card);border:1px solid var(--border);border-radius:12px;overflow-wrap:anywhere}
.card:hover{border-color:var(--muted-foreground)}
.card span{display:block;margin-top:2px;font-size:12.5px}
footer{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-top:14px;font-size:12.5px}
footer button{padding:6px 12px;cursor:pointer;color:var(--foreground);background:none;border:1px solid var(--border);border-radius:99px}
nav{display:none}
@media (max-width:440px){
nav{display:flex;gap:6px;margin-bottom:14px}
nav button{flex:1;min-height:44px;border:0;border-radius:99px;background:none;color:var(--muted-foreground);font-size:15px}
nav button[aria-pressed=true]{background:var(--border);color:inherit;font-weight:600}
#board{display:block}
#board h2,#board section:not(.shown){display:none}
.card{margin-bottom:10px;padding:14px 16px;border-radius:16px;font-size:16px}
.card span,footer{font-size:14px}
footer button{min-height:44px;padding:0 16px}
}`,
  `<nav id="stages"></nav>
<main id="board"></main>
<footer class="quiet"><span>Press a card to move it on.</span><button id="ask">Ask Atlas what’s next</button></footer>`,
  `const stages = ["To do", "Doing", "Done"];
let shown = 0;
$("ask").onclick = async () => {
  const sent = await hermes.send("${boardAsk}");
  $("note").textContent = sent.ok ? "Atlas answers in the chat." : sent.message || "That didn’t go. Try again in a moment.";
};
async function load() {
  const cards = await artifact.query("${boardSQL.read}");
  // A narrow screen shows one stage at a time.
  $("stages").replaceChildren(...stages.map((name, place) => {
    const button = made("button", name + " " + cards.filter((card) => card.place === place).length);
    button.setAttribute("aria-pressed", place === shown);
    button.onclick = () => { shown = place; load(); };
    return button;
  }));
  $("board").replaceChildren(...stages.map((name, place) => {
    const mine = cards.filter((card) => card.place === place);
    const column = document.createElement("section");
    if (place === shown) column.className = "shown";
    column.setAttribute("aria-label", name);
    const title = made("h2", name);
    title.append(made("span", mine.length, "quiet"));
    column.append(title, ...mine.map((card) => {
      const button = made("button", card.title, "card");
      button.append(made("span", card.note, "quiet"));
      button.onclick = () => change("${boardSQL.move}", [(place + 1) % 3, card.id]);
      return button;
    }));
    return column;
  }));
}`
)

export const signupsSite = 'stats.example.com'
export const signupsSQL = { read: 'SELECT day, count FROM signups ORDER BY day' }

export const signupsPage = page(
  `.numbers{display:flex;flex-wrap:wrap;gap:28px;margin-bottom:18px}
.numbers b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
#days{display:flex;align-items:flex-end;gap:8px}
#days div{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px}
#days i{width:100%;min-height:3px;border-radius:6px 6px 0 0;background:var(--accent)}`,
  `<div class="numbers"><div><b id="total"></b><span class="quiet">signups in 7 days</span></div>
<div><b id="growth"></b><span class="quiet">on the week before</span></div>
<div><b id="visitors">–</b><span class="quiet">on the site now</span></div></div>
<div id="days" role="img"></div>`,
  `const sum = (days) => days.reduce((total, day) => total + day.count, 0);
async function load() {
  const days = await artifact.query("${signupsSQL.read}");
  const week = days.slice(-7), before = days.slice(-14, -7), most = Math.max(...week.map((day) => day.count));
  $("total").textContent = sum(week);
  $("growth").textContent = "+" + Math.round((sum(week) / sum(before) - 1) * 100) + "%";
  $("days").setAttribute("aria-label", week.map((day) => day.day + ": " + day.count).join(", "));
  $("days").replaceChildren(...week.map((day) => {
    const column = document.createElement("div"), bar = document.createElement("i");
    bar.style.height = (day.count / most) * 150 + "px";
    column.append(made("span", day.count), bar, made("span", new Date(day.day).toLocaleDateString(undefined, { weekday: "short" }), "quiet"));
    return column;
  }));
}
fetch("https://${signupsSite}/now").then((answer) => answer.json()).then((now) => ($("visitors").textContent = now.visitors)).catch(() => {});`
)

export const pressSQL = {
  read: 'SELECT id, name, outlet, sent FROM people ORDER BY id',
  send: 'UPDATE people SET sent = ? WHERE id = ?'
}

export const pressPage = page(
  `table{width:100%;border-collapse:collapse}
th{font-size:12.5px;font-weight:400;text-align:left}
th,td{padding:10px 8px 10px 0;border-bottom:1px solid var(--border)}
td:last-child,th:last-child{width:44px;padding-right:0;text-align:right}
input{width:17px;height:17px;accent-color:var(--accent)}`,
  `<table><thead><tr class="quiet"><th>Name</th><th>Writes for</th><th>Sent</th></tr></thead><tbody id="people"></tbody></table>`,
  `async function load() {
  const people = await artifact.query("${pressSQL.read}");
  $("people").replaceChildren(...people.map((person) => {
    const row = document.createElement("tr"), cell = document.createElement("td"), box = document.createElement("input");
    box.type = "checkbox";
    box.checked = person.sent === 1;
    box.setAttribute("aria-label", "Sent to " + person.name);
    box.onchange = () => change("${pressSQL.send}", [box.checked ? 1 : 0, person.id]);
    cell.append(box);
    row.append(made("td", person.name), made("td", person.outlet, "quiet"), cell);
    return row;
  }));
}`
)

export const readingSQL = {
  read: 'SELECT id, title, about, done FROM papers ORDER BY done, id',
  finish: 'UPDATE papers SET done = ? WHERE id = ?'
}

export const readingPage = page(
  `label{display:flex;gap:11px;align-items:flex-start;padding:12px 0;border-bottom:1px solid var(--border);cursor:pointer}
input{flex:none;width:17px;height:17px;margin:2px 0 0;accent-color:var(--accent)}
label span span{display:block;margin-top:2px;font-size:12.5px}
.done{color:var(--muted-foreground);text-decoration:line-through}`,
  `<main id="papers"></main>`,
  `async function load() {
  const papers = await artifact.query("${readingSQL.read}");
  $("papers").replaceChildren(...papers.map((paper) => {
    const row = document.createElement("label"), box = document.createElement("input"), words = document.createElement("span");
    box.type = "checkbox";
    box.checked = paper.done === 1;
    box.onchange = () => change("${readingSQL.finish}", [box.checked ? 1 : 0, paper.id]);
    words.append(made("div", paper.title, paper.done ? "done" : ""), made("span", paper.about, "quiet"));
    row.append(box, words);
    return row;
  }));
}`
)

/** `?demo-broken-artifact`: what the launch board is then. */
export const brokenPage = '<!doctype html><script>drawBoard()</script>'
