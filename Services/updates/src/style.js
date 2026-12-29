/** How `/versions` looks, light and dark. The blues run from the newest version to older ones. */
export const style = `
:root{color-scheme:light dark;--page:light-dark(#f5f5f7,#0b0c0e);--card:light-dark(#fff,#151619);--ink:light-dark(#111214,#f3f4f6);--body:light-dark(#45484f,#b9bdc6);--meta:light-dark(#686c75,#8f949f);--line:light-dark(#e3e4e8,#282a30);--well:light-dark(#ececef,#1f2126);--good:light-dark(#0a7d1c,#3ecf5b);--bad:light-dark(#c4212b,#ff7b7b);--radius:16px}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--body);font:400 15px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
h1,h2,p,dl,dd,ol,ul{margin:0;padding:0}ol,ul{list-style:none}h1,h2,b{color:var(--ink);font-weight:600}small{font-size:13px;color:var(--meta)}a{color:inherit}
header,main{max-width:820px;margin:0 auto;padding:0 20px}
header{display:flex;align-items:center;gap:10px;padding-top:32px;padding-bottom:20px}header img{display:block;border-radius:7px}h1{font-size:20px;letter-spacing:-.015em}
main{padding-bottom:72px}
:focus-visible{outline:2px solid light-dark(#2370cd,#84b9f3);outline-offset:2px}

header .choice{margin-left:auto}.choice{display:inline-flex;padding:2px;border-radius:10px;background:var(--well)}
.choice a{display:flex;align-items:center;min-height:32px;padding:0 14px;border-radius:8px;font-size:14px;font-weight:500;text-decoration:none;color:var(--meta)}
.choice a[aria-current]{background:light-dark(#fff,#34373e);color:var(--ink);box-shadow:0 1px 2px rgb(0 0 0/.1)}
.choice.small a{min-height:28px;padding:0 11px;font-size:13px}

.panel{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:22px;margin-bottom:16px}
.title{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}h2{font-size:16px;letter-spacing:-.01em}
.newest{padding-bottom:0}
.top{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.newest h2{font-size:21px;line-height:1.25;letter-spacing:-.02em;margin:8px 0 6px;text-wrap:balance}
.state{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600;color:var(--good)}
.state::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
.is-stopped .state{color:var(--bad)}.is-stopped .state::before{border-radius:2px}
.meta{font-size:13px;color:var(--meta)}.meta b{font-weight:600;margin-right:6px}.meta span::before{content:"·";margin:0 6px}
.told{margin-top:14px;max-width:62ch}
dl{display:grid;grid-template-columns:repeat(var(--figures),1fr);margin:22px -22px 0;border-top:1px solid var(--line)}
dl>div{padding:16px 12px 18px 22px;border-left:1px solid var(--line)}dl>div:first-child{border-left:0}
dt{font-size:13px;color:var(--meta)}dd{font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-.02em;color:var(--ink);margin-top:4px;font-variant-numeric:tabular-nums}
dd small{display:block;font-weight:400;line-height:1.45;letter-spacing:0;margin-top:2px}dd.words{font-size:17px;line-height:30px;letter-spacing:-.01em}dd.bad{color:var(--bad)}

button{font:inherit;font-size:14px;font-weight:600;min-height:36px;padding:0 16px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer;flex:none}
button:hover{background:var(--well)}button.stop{color:var(--bad)}button.sure{background:light-dark(#c4212b,#b92a33);border-color:transparent;color:#fff}button.sure:hover{background:light-dark(#a81b24,#cc333d)}
.question{width:min(400px,calc(100vw - 32px));margin:auto;padding:22px;border:1px solid var(--line);border-radius:18px;background:var(--card);color:var(--body);box-shadow:0 24px 64px rgb(0 0 0/.28)}
.question::backdrop{background:rgb(0 0 0/.36)}.question h2{font-size:18px;margin-bottom:10px}.question p{margin-bottom:10px}.question form{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
.problem{margin-bottom:16px;padding:12px 16px;border-radius:12px;color:var(--bad);background:light-dark(#fdecec,#2c1718)}

.legend{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;margin-bottom:18px}.legend li{display:flex;align-items:center;gap:7px}
.legend i,.tip i{width:10px;height:10px;border-radius:3px;flex:none}
.v1{background:light-dark(#0e3d7e,#cce3fd)}.v2{background:light-dark(#2370cd,#84b9f3)}.v3{background:light-dark(#519ced,#338ced)}.v4{background:light-dark(#84b9f3,#1b64be)}.rest{background:light-dark(#c6c9d1,#484c55)}i.stopped,b.stopped{background:light-dark(#dc3c3d,#eb6263)}
.plot{position:relative;height:216px;padding:0 0 26px 42px}
.lines{position:absolute;inset:0 0 26px 42px;display:flex;flex-direction:column;justify-content:space-between}
.lines span{height:0;border-top:1px solid var(--line);font-size:12px;line-height:0;text-indent:-42px;color:var(--meta);font-variant-numeric:tabular-nums}
.columns{position:relative;display:flex;height:100%;gap:2px}
.columns li{position:relative;flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;border-radius:4px}
.columns b{display:block;width:100%;max-width:26px;min-height:2px}.columns b:first-child{border-radius:4px 4px 0 0}
.columns li:hover b,.columns li:focus-visible b{filter:brightness(1.1)}
.columns li:hover::before,.columns li:focus-visible::before{content:"";position:absolute;inset:-6px -1px 0;background:var(--ink);opacity:.06;border-radius:6px}
.columns u{position:absolute;top:calc(100% + 7px);left:50%;translate:-50%;font-size:12px;color:var(--meta);text-decoration:none;white-space:nowrap}
.columns li:last-child u{left:auto;right:0;translate:none}
.tip{position:absolute;z-index:2;top:12px;left:calc(100% + 8px);display:none;width:max-content;min-width:168px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--card);box-shadow:0 10px 28px rgb(0 0 0/.18);font-size:13px;pointer-events:none}
.columns li:nth-last-child(-n+7) .tip,.columns:has(li:nth-child(20)) li:nth-last-child(-n+15) .tip{left:auto;right:calc(100% + 8px)}
.columns li:hover .tip,.columns li:focus-visible .tip{display:block}.columns:hover li:focus-visible:not(:hover) .tip{display:none}
.tip strong{color:var(--ink);font-weight:600}.tip p{display:flex;align-items:center;gap:8px;margin-top:4px}.tip em{margin-left:auto;padding-left:18px;font-style:normal;color:var(--ink);font-variant-numeric:tabular-nums}.tip .sum{color:var(--meta)}
.empty{text-align:center;padding:36px 20px 40px}.empty p{color:var(--ink);font-weight:600;margin-bottom:4px}.empty small{display:block;max-width:44ch;margin:0 auto}

.history{margin-top:32px}.history>h2,summary{font-size:16px;font-weight:600;color:var(--ink);margin:0 2px 10px}.history .panel{padding:0}
.history li{display:grid;grid-template-columns:minmax(0,1fr) 168px 116px 76px;align-items:center;gap:16px;padding:13px 22px;border-top:1px solid var(--line)}.history li:first-child{border-top:0}
.name b{display:block;font-weight:500;text-wrap:pretty}.name small{display:block}
.share{display:flex;align-items:center;gap:10px}.share span{flex:1;height:6px;border-radius:3px;background:var(--well);overflow:hidden}.share i{display:block;height:100%;border-radius:3px;background:light-dark(#2370cd,#84b9f3)}.share em{font-style:normal;font-size:13px;width:38px;text-align:right;font-variant-numeric:tabular-nums}
.fails{font-size:13px}.bad{color:var(--bad)}.tag{justify-self:end;font-size:13px;font-weight:500;color:var(--meta)}.tag.live{color:var(--good);font-weight:600}.tag.stopped{color:var(--bad);font-weight:600}
summary{display:flex;align-items:center;gap:8px;min-height:36px;cursor:pointer;margin-bottom:0}summary::-webkit-details-marker{display:none}summary::before{content:"";width:7px;height:7px;border:solid currentColor;border-width:0 1.8px 1.8px 0;rotate:-45deg;margin:0 4px 0 2px;transition:rotate .15s}[open]>summary::before{rotate:45deg}
summary span{font-size:12px;font-weight:600;color:var(--meta);background:var(--well);border-radius:9px;padding:2px 8px}details>p{font-size:14px;margin:0 2px 12px}details li{display:flex!important;justify-content:space-between}
footer{margin:32px 2px 0;font-size:13px;color:var(--meta)}
@media (max-width:640px){header,main{padding-left:16px;padding-right:16px}header{padding-top:20px}.panel{padding:18px}.newest{padding-bottom:0}.top{flex-direction:column;gap:14px}.top button{width:100%;min-height:44px}.top form{width:100%}
dl{grid-template-columns:1fr 1fr;margin:18px -18px 0}dl>div{padding-left:18px}dl>div:nth-child(odd){border-left:0}dl>div:nth-child(n+3){border-top:1px solid var(--line)}
.plot{height:190px}.columns u{font-size:11px}.columns li:nth-last-child(4n+3) u{display:none}
.history .panel{padding:0}.history li{grid-template-columns:minmax(0,1fr) 96px;gap:8px 14px;padding:14px 18px}.name{grid-row:1}.tag{grid-row:1;grid-column:2;align-self:start}.share{grid-column:1}.history li>div:empty{display:none}.fails{justify-self:end}.fails:empty{display:none}.question form button{flex:1;min-height:44px}.choice a{min-height:36px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`
