/**
 * The document an inline widget runs in, served by our server at `widgetFramePath`.
 *
 * The page shows it in an `<iframe sandbox="allow-scripts allow-forms">`, never with
 * `allow-same-origin`: the widget's origin is opaque, so it can't reach the page, its storage or
 * our server (which refuses other sites' requests). It's a document of its own rather than
 * `srcdoc` or a `blob:` because those take the page's Content-Security-Policy, which runs no inline
 * script; this one gets `widgetFramePolicy`, which lets a widget load what it would in Hermes.
 *
 * The page hands the frame a private `MessagePort` with the widget's HTML. The bootstrap keeps the
 * port in a closure and holds on to the functions it calls before the widget's own scripts run, so
 * the widget can neither see the port nor fake a tap or a size: on the Mac those run in a script
 * world of their own. `window.hermes.send` is the one way in that the widget calls; what it sends
 * is checked by the page (`evaluateWidgetIntent`).
 */

export const widgetFramePath = '/api/widget-frame'

/** The frame's sandbox: scripts and forms (a form's submit handler runs; `form-action` stops it leaving). */
export const widgetSandbox = 'allow-scripts allow-forms'

/**
 * What a widget may load: as in Hermes's desktop app, scripts, styles and
 * pictures from the web and inline. It can't be framed by anyone but our page, and can't submit
 * forms anywhere.
 */
export const widgetFramePolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: blob: data:",
  "style-src 'unsafe-inline' https: data:",
  'img-src https: data: blob:',
  'font-src https: data:',
  'media-src https: data: blob:',
  'connect-src https:',
  'frame-src https: data: blob:',
  "worker-src blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'"
].join('; ')

/** How long `send()` waits for the page. The page answers once the gateway has the prompt, a network round trip. */
export const widgetSendTimeoutMs = 20_000

/** The first message, page → frame, with the private port. */
export interface WidgetInit {
  type: 'usualbot:init'
  html: string
  /** The theme's style sheet (`widgetThemeCSS`). */
  css: string
  canSend: boolean
  maxLength: number
}

/** What the frame says through the port. */
export type WidgetFrameMessage =
  | { type: 'size'; height: number; width: number }
  | { type: 'tap' }
  | { type: 'send'; id: number; body: unknown }
  | { type: 'open'; url: string }
  /** The answer to `ping`: this frame still runs the widget it was handed. */
  | { type: 'pong'; id: number }

/** What the page says through the port. */
export type WidgetPageMessage =
  | { type: 'ack'; id: number; ack: unknown }
  | { type: 'theme'; css: string }
  /** Asked when the frame loads again, to tell the widget writing itself in from its page leaving. */
  | { type: 'ping'; id: number }

/** How long a frame that loaded again has to answer `ping` before it's made again. */
export const widgetPingTimeoutMs = 2_000

/**
 * What a frame's page can do besides what every one can, as pieces of the bootstrap: a widget's says its size,
 * an artifact's has its data (`artifactFrame.ts`). They run beside `port`, `say(port, message)`, `next`, `P`,
 * `define`, `apply` and `listen`.
 */
export interface FrameParts {
  /** More of what our page says, as `else if` branches on the message `m`. */
  hears: string
  /** Before the page is written: what it can call, and what's listened for. Opening the document takes away what was listened for earlier. */
  offers: string
  /** Once it's written. */
  follows: string
  /** Before a click on a link is looked at, with what was clicked as `t`. */
  clicked: string
}

/**
 * The bootstrap, as one script. Every global it uses is taken before the page's HTML is written,
 * so the page can't swap one to see the port.
 */
const bootstrap = (parts: FrameParts) => `(function(){
"use strict";
var apply=Reflect.apply,listen=EventTarget.prototype.addEventListener,post=MessagePort.prototype.postMessage,
RO=window.ResizeObserver,now=Date.now,setT=setTimeout,clearT=clearTimeout,P=Promise,
open=Document.prototype.open,write=Document.prototype.write,close=Document.prototype.close,
create=Document.prototype.createElement,getId=Document.prototype.getElementById,
closest=Element.prototype.closest,getAttr=Element.prototype.getAttribute,rect=Element.prototype.getBoundingClientRect,
style=window.getComputedStyle,define=Object.defineProperty,parent=window.parent,
dataOf=Object.getOwnPropertyDescriptor(MessageEvent.prototype,"data").get,started=false;
function say(port,m){try{apply(post,port,[m])}catch(e){}}
apply(listen,window,["message",function(e){
if(started||e.source!==parent||!e.data||e.data.type!=="usualbot:init"||!e.ports||!e.ports[0])return;
started=true;run(e.ports[0],e.data)}]);
function run(port,init){
var next=1,waiting={},lastTap=0,lastH=0,lastW=0;
port.onmessage=function(e){var m=apply(dataOf,e,[]);if(!m)return;
if(m.type==="ack"&&waiting[m.id]){var w=waiting[m.id];delete waiting[m.id];w(m.ack)}
else if(m.type==="theme"){var s=apply(getId,document,["usual-widget-theme"]);if(s)s.textContent=String(m.css)}
else if(m.type==="ping")say(port,{type:"pong",id:m.id})${parts.hears}};
function send(p){
if(typeof p!=="string"||!p.trim())return P.resolve({ok:false,error:"invalid"});
return new P(function(res){var id=next++,done=false,k;
function end(a){if(done)return;done=true;clearT(k);delete waiting[id];res(a)}
k=setT(function(){end({ok:false,error:"undelivered"})},${widgetSendTimeoutMs});
waiting[id]=end;say(port,{type:"send",id:id,body:p})})}
try{define(window,"hermes",{value:Object.freeze({send:send,maxLength:init.maxLength,canSend:!!init.canSend}),enumerable:true})}catch(e){}
// Storage ends with the widget; an opaque origin has none of its own.
try{var mem={},store={getItem:function(k){k=String(k);return k in mem?mem[k]:null},setItem:function(k,v){mem[String(k)]=String(v)},
removeItem:function(k){delete mem[String(k)]},clear:function(){mem={}},key:function(i){return Object.keys(mem)[i]||null},
get length(){return Object.keys(mem).length}};
define(window,"localStorage",{value:store,configurable:true});define(window,"sessionStorage",{value:store,configurable:true})}catch(e){}
var html=String(init.html),doctype=/^\\s*<!doctype[^>]*>/i.exec(html),head=doctype?doctype[0]:"<!doctype html>";
var theme='<meta name="viewport" content="width=device-width,initial-scale=1"><style id="usual-widget-theme">'+String(init.css).replace(/</g,"\\\\3c ")+"</style>";
apply(open,document,[]);apply(write,document,[head+theme]);${parts.offers}apply(write,document,[doctype?html.slice(doctype[0].length):html]);apply(close,document,[]);
// Only a trusted event counts as a tap, which a script can't make; a click counts too, as a screen reader presses with one.
function seen(e){if(!e.isTrusted)return;var t=now();if(t-lastTap<250)return;lastTap=t;say(port,{type:"tap"})}
["pointerdown","keydown","click"].forEach(function(n){apply(listen,window,[n,seen,true])});
apply(listen,window,["click",function(e){var t=e.target;if(!t||!t.closest)return;${parts.clicked}
var a=apply(closest,t,["a[href]"]);if(!a||e.defaultPrevented)return;
var href=apply(getAttr,a,["href"])||"";if(href.charAt(0)==="#")return;
// The page stays; a link you tap opens in a new tab, as a link in a message does.
e.preventDefault();if(e.isTrusted)say(port,{type:"open",url:a.href})},false]);
try{define(window,"open",{value:function(u){if(u)say(port,{type:"open",url:String(u)});return null},configurable:true})}catch(e){}
${parts.follows}}
})()`

/** A frame's document: nothing but the bootstrap, which waits for the page. */
export function frameHTML(title: string, parts: FrameParts): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><script>${bootstrap(parts)}</script></head><body></body></html>`
}

export const widgetFrameHTML = frameHTML('Widget', {
  hears: '',
  offers: '',
  clicked: `
var el=apply(closest,t,["[data-hermes-send]"]);if(el){send(apply(getAttr,el,["data-hermes-send"])||"");return}`,
  follows: `// Height is the body's (the document's own is never less than the frame, so it couldn't shrink); width is the span of the body's children, so a fixed-width widget sits at its own width.
function size(){var b=document.body;if(!b)return;var r=apply(rect,b,[]);
var h=Math.max(b.scrollHeight,r.bottom+scrollY+(parseFloat(style(b).marginBottom)||0));
var L=Infinity,R=0,k=b.children;for(var i=0;i<k.length;i++){var c=apply(rect,k[i],[]);if(c.width===0&&c.height===0)continue;
if(c.left<L)L=c.left;if(c.right>R)R=c.right}
var w=R>L?Math.ceil(R-L):0;h=Math.ceil(h);
if(Math.abs(h-lastH)>1||Math.abs(w-lastW)>1){lastH=h;lastW=w;say(port,{type:"size",height:h,width:w})}}
if(typeof RO==="function"){var o=new RO(size);o.observe(document.documentElement);if(document.body)o.observe(document.body)}
apply(listen,window,["load",size]);size()`
})

/** The app's look, under the names Hermes gives widgets (`var(--foreground)` and kin), first in the page so the page's own rules win. */
export interface WidgetTheme {
  dark: boolean
  foreground: string
  mutedForeground: string
  accent: string
  border: string
  card: string
  /** The chat's text size, in px. */
  fontSize: number
}

export function widgetThemeCSS(theme: WidgetTheme): string {
  const size = Math.round(theme.fontSize * 10) / 10
  return (
    `:root{color-scheme:${theme.dark ? 'dark' : 'light'};--foreground:${theme.foreground};` +
    `--muted-foreground:${theme.mutedForeground};--accent:${theme.accent};--border:${theme.border};--card:${theme.card}}` +
    `html,body{margin:0;padding:0;background:transparent;color:var(--foreground);` +
    `font:${size}px -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%}`
  )
}
