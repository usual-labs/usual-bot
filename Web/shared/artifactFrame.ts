/**
 * The document an artifact runs in, served by our server at `artifactFramePath`. It's an inline widget's frame
 * (`widgetFrame.ts`: sandboxed, no origin of its own, one private port to the app) with three differences:
 *
 * - The page has its data through `window.artifact`.
 * - It loads from far fewer places. What you type in an artifact is kept, so the page can only reach the code
 *   libraries below and the sites you let it.
 * - Only its scripts act, never its HTML. A routine fills it with words from emails and the web, and a page that
 *   shows a row as HTML would let those words write to the Bot at your next tap: so no `onclick`, and no
 *   `data-hermes-send`. The plugin refuses a page with either (`checked_page` in `artifacts.py`).
 *
 * The plugin's guide tells Bots what a page can do (`Integrations/usual-bot/skills/artifacts/SKILL.md`): change
 * the two together.
 */
import { frameHTML, type WidgetFrameMessage, type WidgetInit, type WidgetPageMessage, type WidgetTheme, widgetThemeCSS } from './widgetFrame.js'

export const artifactFramePath = '/api/artifact-frame'

/** Where a page may load code and fonts from without asking. `LIBRARIES` in `Integrations/usual-bot/artifacts.py` is the same list. */
export const artifactLibraries = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'unpkg.com', 'esm.sh', 'fonts.googleapis.com', 'fonts.gstatic.com'] as const

/** A site's public name, as the plugin takes it. Checked again here, as it goes into the frame's rules. */
const site = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/

/** The frame's address, for a page you let load from `sites`. */
export function artifactFrameAddress(sites: readonly string[]): string {
  return sites.length === 0 ? artifactFramePath : `${artifactFramePath}?sites=${sites.filter((host) => site.test(host)).join(',')}`
}

/** What a page may load: libraries and fonts, and from the `sites` you let it also pictures, data and pages. No frame of it can go anywhere else. */
export function artifactFramePolicy(sites: readonly string[]): string {
  const allowed = sites.filter((host) => site.test(host)).map((host) => ` https://${host}`)
  const libraries = artifactLibraries.map((host) => ` https://${host}`)
  const own = allowed.join('')
  const both = [...libraries, ...allowed].join('')
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' blob: data:${both}`,
    "script-src-attr 'none'",
    `style-src 'unsafe-inline' data:${both}`,
    `font-src data:${both}`,
    `connect-src data: blob:${both}`,
    `img-src data: blob:${own}`,
    `media-src data: blob:${own}`,
    `frame-src ${own === '' ? "'none'" : own.trim()}`,
    'worker-src blob:',
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'"
  ].join('; ')
}

/**
 * What this app's `window.artifact` offers. It goes up when a page can use something an older app doesn't have; the
 * plugin then says of each page which it needs (`needs`), and an app with less says to update instead of running it.
 */
export const artifactVersion = 1

/** SQL and the values for its `?`s. */
export type ArtifactStatement = [sql: string, params: unknown]

export type ArtifactInit = WidgetInit

/** What an artifact's frame says through the port, besides what every one does. */
export type ArtifactFrameMessage =
  | Exclude<WidgetFrameMessage, { type: 'size' }>
  /** The page reads or changes its data. */
  | { type: 'ask'; id: number; statements: ArtifactStatement[]; write: boolean }
  /** The whole page is there and its scripts ran. */
  | { type: 'loaded' }
  /** A script of the page's failed and nothing caught it. `isBlank`: there's nothing to see. */
  | { type: 'failed'; message: string; line: number; isBlank: boolean }
  /** A page that failed with nothing to see shows something after all. */
  | { type: 'drawn' }

export type ArtifactPageMessage =
  | WidgetPageMessage
  /** The answer to `ask`: one for each statement, or why there's none. `isOffline`: it isn't the page's fault. */
  | { type: 'answer'; id: number; answers?: unknown; error?: string; isOffline?: boolean }
  /** Someone else changed the data. */
  | { type: 'changed' }

export const artifactFrameHTML = frameHTML('Artifact', {
  hears: `
else if(m.type==="answer"&&asks[m.id]){var k=asks[m.id];delete asks[m.id];
if(typeof m.error==="string"){var x=new Error(m.error);if(m.isOffline)excused.add(x);k[1](x)}else k[0](m.answers)}
else if(m.type==="changed")heard.slice().forEach(function(f){try{f()}catch(x){failed(x,0)}})`,
  offers: `
var asks={},heard=[],excused=new WeakSet(),said=0;
// WebRTC sends past the frame's rules, and no browser has one for it yet.
["RTCPeerConnection","webkitRTCPeerConnection"].forEach(function(n){delete window[n]});
function ask(list,writes){return new P(function(yes,no){
// As JSON, which is how it travels: what JSON can't say is refused here rather than lost.
try{list=JSON.parse(JSON.stringify(list))}catch(x){no(x);return}
var id=next++;asks[id]=[yes,no];say(port,{type:"ask",id:id,statements:list,write:writes})})}
function statement(sql,params){return[String(sql),params==null?null:params]}
function records(a){var c=a.columns||[];return(a.rows||[]).map(function(r){var o={};c.forEach(function(n,i){o[n]=r[i]});return o})}
function change(a){return{changes:a.changes||0,lastId:a.last_id==null?null:a.last_id,rows:records(a)}}
define(window,"artifact",{value:Object.freeze({version:${artifactVersion},
query:function(sql,params){return ask([statement(sql,params)],false).then(function(a){return records(a[0])})},
run:function(sql,params){return ask([statement(sql,params)],true).then(function(a){return change(a[0])})},
batch:function(list){return ask(Array.from(list,function(s){return Array.isArray(s)?statement(s[0],s[1]):statement(s)}),true).then(function(a){return a.map(change)})},
onChange:function(f){if(typeof f==="function")heard.push(f)}}),enumerable:true});
function blank(){var b=document.body;return!b||(!b.innerText.trim()&&!b.querySelector("canvas,svg,img,video,button,input,select,textarea,iframe"))}
// A moment later, and once more when there's nothing yet: a page that fails halfway may still draw. A few are enough to say what's wrong.
function failed(x,line){if(x&&typeof x==="object"&&excused.has(x)||said>=3)return;said++;
var words=String(x&&x.message||x||"Something in the page failed").slice(0,500);
function tell(){var b=blank();say(port,{type:"failed",message:words,line:line||0,isBlank:b});if(b)look(20)}
setT(function(){blank()?setT(tell,1100):tell()},400)}
function look(times){setT(function(){if(!blank())say(port,{type:"drawn"});else if(times>1)look(times-1)},500)}
apply(listen,window,["error",function(e){var t=e.target;
if(t&&t!==window){if(t.tagName==="SCRIPT")failed("Couldn’t load "+t.src,0)}else failed(e.error||e.message,e.lineno)},true]);
apply(listen,window,["unhandledrejection",function(e){failed(e.reason,0)}]);
apply(listen,window,["load",function(){say(port,{type:"loaded"})}]);
`,
  follows: '',
  clicked: ''
})

/** The app's look, as the guide names it: a widget's, with the page's own ground and room round the content. */
export function artifactThemeCSS(theme: WidgetTheme & { background: string }): string {
  return `${widgetThemeCSS(theme)}:root{--background:${theme.background}}body{padding:16px;box-sizing:border-box}`
}
