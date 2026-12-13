/**
 * Port of UsualUI/Thread/RenderedPage.swift and RenderedFrame.swift, for a browser: the document a
 * ```mermaid block is drawn in, served by our server at `renderedFramePath`.
 *
 * As on the Mac, the renderer isn't a package: the frame loads pinned Mermaid from jsDelivr only
 * when a reply has a diagram (decisions.md › Rich replies), with a subresource integrity hash so a
 * swapped CDN file can't run beside the Bot's words. Hermes's desktop app has no Mermaid package
 * either (v1.0.2), so the web follows the Mac. Maths needs no frame: the page has KaTeX already.
 *
 * The page shows it in an `<iframe sandbox="allow-scripts">`, never with `allow-same-origin`, and
 * hands it the diagram's source through a private `MessagePort`. It reports back the drawn height,
 * or that it failed: offline before the browser kept the script, a syntax error, or too slow.
 */

export const renderedFramePath = '/api/rendered-frame'

export const renderedSandbox = 'allow-scripts'

/** Pinned, so a release can't change what a reply looks like. Changing it is a decision, with the hash. */
export const mermaidScript = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js'
export const mermaidIntegrity = 'sha384-rbtjAdnIQE/aQJGEgXrVUlMibdfTSa4PQju4HDhN3sR2PmaKFzhEafuePsl9H/9I'

/** The frame loads only Mermaid from jsDelivr and connects nowhere: no `fetch`, images only from `data:`, no forms or base URL. */
export const renderedFramePolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'"
].join('; ')

/** How long the renderer has to load and draw before the block stays as its code. */
export const renderTimeoutMs = 12_000

/** The page → frame message, with the private port. */
export interface RenderInit {
  type: 'usualbot:render'
  source: string
  dark: boolean
  /** The theme's style sheet (`widgetThemeCSS`), so the diagram's text matches the reply's. */
  css: string
}

/** What the frame says through the port: drawn, with its height (again whenever it changes), or failed. */
export type RenderReport = { type: 'rendered'; height: number } | { type: 'failed' }

/** A report's height, kept sane; `null` for anything that isn't one. */
export function reportedHeight(report: unknown): number | 'failed' | null {
  if (typeof report !== 'object' || report === null) return null
  const message = report as { type?: unknown; height?: unknown }
  if (message.type === 'failed') return 'failed'
  if (message.type !== 'rendered' || typeof message.height !== 'number' || !Number.isFinite(message.height) || message.height <= 0) return null
  return Math.ceil(Math.min(message.height, 4000))
}

const bootstrap = `(function(){
"use strict";var started=false;
window.addEventListener("message",function(e){
if(started||e.source!==window.parent||!e.data||e.data.type!=="usualbot:render"||!e.ports||!e.ports[0])return;
started=true;run(e.ports[0],e.data)});
function run(port,init){
var over=false,c=document.getElementById("c");
function post(m){try{port.postMessage(m)}catch(x){}}
function fail(){if(over)return;over=true;post({type:"failed"})}
function measure(){post({type:"rendered",height:Math.ceil(c.getBoundingClientRect().height)})}
function done(){if(over)return;over=true;measure();if(typeof ResizeObserver==="function")new ResizeObserver(measure).observe(c)}
document.getElementById("t").textContent=String(init.css);
setTimeout(fail,${renderTimeoutMs});
var s=document.createElement("script");s.integrity=${JSON.stringify(mermaidIntegrity)};s.crossOrigin="anonymous";
s.src=${JSON.stringify(mermaidScript)};s.onerror=fail;
s.onload=function(){try{
mermaid.initialize({startOnLoad:false,securityLevel:"strict",suppressErrorRendering:true,
theme:init.dark?"dark":"neutral",fontFamily:"-apple-system,system-ui,sans-serif"});
mermaid.render("usual-diagram",String(init.source)).then(function(r){c.innerHTML=r.svg;done()},fail)
}catch(x){fail()}};
document.head.appendChild(s)}
})()`

/** The frame's document: nothing but the bootstrap, which waits for the page. */
export const renderedFrameHTML =
  '<!doctype html><html><head><meta charset="utf-8"><title>Diagram</title>' +
  '<meta name="viewport" content="width=device-width,initial-scale=1"><style id="t"></style>' +
  '<style>#c{line-height:1.45;overflow-wrap:anywhere}#c svg{display:block;max-width:100%;height:auto}</style>' +
  `<script>${bootstrap}</script></head><body><div id="c"></div></body></html>`
