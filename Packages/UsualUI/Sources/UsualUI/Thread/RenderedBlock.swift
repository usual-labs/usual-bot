import SwiftUI

/// A diagram or formula drawn in a web page (`RenderedFrame`), showing `fallback` (the block as
/// written) until the page says it's drawn, and for good if it fails: offline before the
/// renderer was ever fetched, a syntax error, or too slow. The page runs only on screen, as a
/// widget's does, and a placeholder of its size stands in after it scrolls away.
struct RenderedBlock<Fallback: View>: View {
    let kind: RenderedPage.Kind
    /// Set while the page shows the block drawn, for chrome that belongs to the drawing.
    var drawn: Binding<Bool>? = nil
    @ViewBuilder let fallback: () -> Fallback

    @Environment(\.conversationSight) private var sight
    @Environment(\.messageTextSize) private var textSize
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.self) private var environment
    @Environment(\.gatewayOnline) private var isOnline
    @State private var height: CGFloat?
    @State private var failed = false
    @State private var isVisible = false
    @State private var isRunning = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if failed || height == nil { fallback() }
            if !failed {
                if isRunning {
                    RenderedFrame(html: html) { report in
                        switch report {
                        case .rendered(let size): if size != height { height = size }
                        case .failed: failed = true
                        }
                    }
                    // Laid out at full width while it draws, unseen under the block as written.
                    .frame(height: height ?? 1)
                    .opacity(height == nil ? 0 : 1)
                    .accessibilityHidden(height == nil)
                } else if let height {
                    Color.clear.frame(height: height)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onChange(of: !failed && height != nil, initial: true) { _, shows in drawn?.wrappedValue = shows }
        .onInSight { isVisible = $0 }
        // Back online, a block that couldn't fetch its renderer tries again. The gateway's
        // connection stands in for the network's, as it does for a widget.
        .onChange(of: isOnline) { _, online in
            if online, failed {
                failed = false
                height = nil
            }
        }
        .task(id: wanted) {
            if wanted {
                isRunning = true
            } else if isRunning {
                // sleep-ok: a page scrolled away stays a little, in case you scroll back.
                try? await Task.sleep(for: .seconds(20))
                if !Task.isCancelled { isRunning = false }
            }
        }
    }

    /// On screen, as a widget's page: rooms, the ⌥Space panel and files hold no kept conversation,
    /// and `onInSight` falls back to the scroll view's own visibility there.
    private var wanted: Bool { isVisible && sight.isShown }

    private var html: String {
        RenderedPage.html(
            kind, theme: WidgetPage.Theme(colorScheme: colorScheme, in: environment, fontSize: Double(textSize)))
    }
}

/// A ```mermaid block, drawn. Drawn, a bar over it has Copy and Show Code, a way back to the
/// source; not drawn, it's the code block it was.
struct DiagramBlock: View {
    let source: String
    @State private var showsCode = false
    @State private var drawn = false

    var body: some View {
        if showsCode {
            CodeBlock(
                language: "mermaid", code: source,
                alternative: (title: String(localized: "Show Diagram"), action: { showsCode = false }))
        } else {
            VStack(alignment: .trailing, spacing: 4) {
                if drawn { bar }
                RenderedBlock(kind: .diagram(source), drawn: $drawn) {
                    CodeBlock(language: "mermaid", code: source)
                }
                .accessibilityElement(children: drawn ? .ignore : .contain)
                .accessibilityLabel(Text("Diagram"))
                .accessibilityValue(drawn ? Text(verbatim: source) : Text(verbatim: ""))
            }
        }
    }

    private var bar: some View {
        HStack(spacing: 14) {
            Text("diagram").foregroundStyle(Theme.secondaryInk)
            Spacer()
            Button("Copy") { Clipboard.copy(source) }
            Button("Show Code") { showsCode = true }
        }
        .buttonStyle(.clickable)
        .scaledFont(size: 12, weight: .medium)
        .foregroundStyle(Theme.secondaryInk)
        .zoomedFrame(minHeight: 28)
    }
}

/// Maths in a reply, typeset. A formula on its own lines falls back to its TeX in a code block,
/// a paragraph to the paragraph as Markdown shows it, formulas as written.
struct MathBlock: View {
    let source: MathSource
    /// Find's phrase, marked in the page's words (`MathText.words`).
    private var foundWords = FoundWords()
    @Environment(\.self) private var environment

    init(source: MathSource) {
        self.source = source
    }

    var body: some View {
        if source.display {
            RenderedBlock(kind: .formula(source.text)) {
                CodeBlock(language: "TeX", code: source.text)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Formula"))
        } else {
            let find = foundWords.highlight.map { ($0.query, $0.css(in: environment)) }
            RenderedBlock(kind: .paragraph(MathText.html(paragraph: source.text, find: find))) {
                MarkdownView(blocks: MarkdownBlock.plainBlocks(source.text))
            }
        }
    }
}
