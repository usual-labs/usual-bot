/**
 * The page an inline widget, a diagram or an artifact runs in: the Mac's own frames (`Web/shared`), inside
 * a page of ours with nothing else on it. What's in the frame can't reach ours, only the port it was
 * handed. It can call the app itself, as any frame in a web view can, so what's really from the port
 * says `token`, which only our page knows. `stays`: the frame can't go anywhere its rules don't let it load a
 * frame from; those hold inside it, and only our page's hold the frame itself.
 */
export function framePage({ html, policy, sandbox, token, stays = false }: { html: string; policy: string; sandbox: string; token: string; stays?: boolean }): string {
  // The web's server sends the frame's rules; here they're in the frame. Who may frame it can't be said there, and only our page does.
  const rules = policy
    .split('; ')
    .filter((rule) => !rule.startsWith('frame-ancestors'))
    .join('; ')
  const hold = stays ? `<meta http-equiv="Content-Security-Policy" content="${rules.split('; ').find((rule) => rule.startsWith('frame-src ')) ?? "frame-src 'none'"}">` : ''
  const frame = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${rules}">`)
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">${hold}
<style>html,body{margin:0;height:100%;background:transparent}iframe{display:block;width:100%;height:100%;border:0;background:transparent}</style></head><body><iframe id="frame" sandbox="${sandbox}"></iframe><script>(function(){
var frame=document.getElementById("frame"),port=null,app=window.ReactNativeWebView;
function tell(message){app.postMessage(JSON.stringify({token:${JSON.stringify(token)},message:message}))}
window.begin=function(init){var loaded=false;frame.addEventListener("load",function(){if(loaded)return;loaded=true;
var channel=new MessageChannel();port=channel.port1;port.onmessage=function(event){tell(event.data)};
frame.contentWindow.postMessage(init,"*",[channel.port2])});
frame.srcdoc=${inScript(frame)}};
window.say=function(message){if(port)port.postMessage(message)};
tell({type:"here"})})()</script></body></html>`
}

/** A string for a script in a page: `</script>` in it doesn't end the script. */
export const inScript = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
