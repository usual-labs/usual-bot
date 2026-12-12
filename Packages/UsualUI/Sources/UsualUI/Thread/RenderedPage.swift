import Foundation

/// The page a diagram or a formula is drawn in (`RenderedBlock`): the app's own HTML, with the
/// agent's Mermaid or TeX as data, and the renderer loaded from a CDN only when a reply has one,
/// as widgets load their libraries. Its script tells the app how it went (`RenderedFrame`).
enum RenderedPage {
    enum Kind: Equatable {
        /// A ```mermaid block's source.
        case diagram(String)
        /// A display formula's TeX.
        case formula(String)
        /// A paragraph with formulas in it, as `MathText.html` makes it.
        case paragraph(String)
    }

    /// Pinned versions, so a release of either can't change what a reply looks like. Changing
    /// one is a decision (decisions.md › Rich replies).
    static let mermaid = URL(string: "https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js")!
    static let katex = URL(string: "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js")!
    static let katexStyle = URL(string: "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css")!

    /// Subresource integrity of the pinned files, computed from them: WebKit refuses a file that
    /// changed, so a swapped CDN file can't run in a page that holds the agent's words. Change
    /// these with the versions.
    static let integrity: [URL: String] = [
        mermaid: "sha384-rbtjAdnIQE/aQJGEgXrVUlMibdfTSa4PQju4HDhN3sR2PmaKFzhEafuePsl9H/9I",
        katex: "sha384-7zkQWkzuo3B5mTepMUcHkMB5jZaolc2xDwL6VFqjFALcbeS9Ggm/Yr2r3Dy4lfFg",
        katexStyle: "sha384-nB0miv6/jRmo5UMMR1wu3Gz6NLsoTkbqJghGIsx//Rlm+ZU03BU6SQNC66uf4l5+",
    ]

    /// The page loads only the renderer, its style and fonts from jsDelivr, and connects nowhere:
    /// no `fetch`, images only from `data:`, no forms or base URL.
    static let contentSecurityPolicy =
        "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; "
        + "style-src 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net; "
        + "img-src data:; base-uri 'none'; form-action 'none'"

    /// How long the renderer has to load and draw before the block stays as its code.
    static let timeout = 12

    static let channel = "render"

    /// What the page reports: drawn, with its size, or failed (offline, a syntax error, too slow).
    enum Report: Equatable {
        case rendered(height: CGFloat)
        case failed
    }

    static func report(from body: Any) -> Report? {
        guard let message = body as? [String: Any], let state = message["state"] as? String else { return nil }
        if state == "failed" { return .failed }
        guard state == "rendered", let height = (message["height"] as? NSNumber)?.doubleValue, height.isFinite,
            height > 0
        else { return nil }
        return .rendered(height: CGFloat(min(height, 4000).rounded(.up)))
    }

    /// The whole page. The theme is the one widgets get (`WidgetPage.Theme`), so a diagram's lines
    /// and a formula's ink match the reply around them in light and dark.
    static func html(_ kind: Kind, theme: WidgetPage.Theme) -> String {
        let library: URL
        let style: String
        let body: String
        let render: String
        switch kind {
        case .diagram(let source):
            library = mermaid
            style = "#c svg{display:block;max-width:100%;height:auto}"
            body = ""
            render = """
                mermaid.initialize({startOnLoad:false,securityLevel:"strict",suppressErrorRendering:true,\
                theme:\(theme.dark ? "\"dark\"" : "\"neutral\""),fontFamily:"-apple-system,system-ui,sans-serif"});\
                mermaid.render("usual-diagram",\(js(source))).then(function(r){\
                document.getElementById("c").innerHTML=r.svg;done()},function(e){fail(e)})
                """
        case .formula(let tex):
            library = katex
            style = katexCSS
            body = MathText.element(tex, display: true)
            render = renderMath
        case .paragraph(let html):
            library = katex
            style = katexCSS
            body = html
            render = renderMath
        }
        let styleLink =
            library == katex
            ? "<link rel=\"stylesheet\" href=\"\(katexStyle.absoluteString)\" "
                + "integrity=\"\(integrity[katexStyle] ?? "")\" crossorigin=\"anonymous\">" : ""
        return """
            <!doctype html><html><head><meta charset="utf-8">\
            <meta http-equiv="Content-Security-Policy" content="\(contentSecurityPolicy)">\
            <meta name="viewport" content="width=device-width,initial-scale=1">\(styleLink)\
            <style>\(theme.css)#c{line-height:1.45;overflow-wrap:anywhere}\
            a{color:var(--accent)}code{font:0.9em ui-monospace,Menlo,monospace;background:var(--card);\
            border-radius:4px;padding:0 3px}\(style)</style></head>\
            <body><div id="c">\(body)</div><script>\(script(library: library, render: render))</script></body></html>
            """
    }

    /// Formulas fill their spans; any that fails fails the block, which then shows as written.
    private static let renderMath = """
        var m=document.querySelectorAll(".m");for(var i=0;i<m.length;i++){\
        katex.render(m[i].textContent,m[i],{displayMode:m[i].getAttribute("data-d")==="1",\
        throwOnError:true,output:"htmlAndMathml",trust:false,strict:"ignore"})}\
        (document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(done)
        """

    private static let katexCSS =
        ".katex{font-size:1.1em}.katex-display{margin:0.2em 0;overflow-x:auto;overflow-y:hidden;padding:2px 0}"

    /// Loads the renderer, runs `render`, and reports: the drawn height, again whenever it changes,
    /// or a failure (the script didn't load, the source didn't parse, or it took too long).
    private static func script(library: URL, render: String) -> String {
        """
        (function(){var h=window.webkit&&webkit.messageHandlers&&webkit.messageHandlers.\(channel);\
        function post(m){if(h)h.postMessage(m)}var over=false;\
        function fail(){if(over)return;over=true;post({state:"failed"})}\
        function measure(){var c=document.getElementById("c");if(!c)return;\
        post({state:"rendered",height:Math.ceil(c.getBoundingClientRect().height)})}\
        function done(){if(over)return;over=true;measure();\
        if(typeof ResizeObserver==="function")new ResizeObserver(measure).observe(document.getElementById("c"))}\
        setTimeout(fail,\(timeout * 1000));\
        var s=document.createElement("script");s.integrity=\(js(integrity[library] ?? ""));\
        s.crossOrigin="anonymous";s.src=\(js(library.absoluteString));s.onerror=fail;\
        s.onload=function(){try{\(render)}catch(e){fail()}};document.head.appendChild(s)})()
        """
    }

    /// `text` as a JavaScript string literal. JSON escapes "/", so a "</script>" in the agent's
    /// source can't end the page's script.
    static func js(_ text: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [text])) ?? Data("[\"\"]".utf8)
        return String(decoding: data.dropFirst().dropLast(), as: UTF8.self)
    }
}
