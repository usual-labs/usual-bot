import SwiftUI

/// A fenced code block with a language label and a copy button. JSON can show as a tree.
struct CodeBlock: View {
    let language: String?
    let code: String
    /// Another way to show the block, as a button by Copy: a diagram's Show Diagram.
    var alternative: (title: String, action: () -> Void)? = nil
    @Environment(\.messageTextSize) private var messageSize
    @State private var showsTree = false
    #if os(iOS)
        private var foundWords = FoundWords()
    #endif

    var body: some View {
        // Parsed for a JSON block only, to offer a tree when it is one, and remembered.
        let tree = isJSON ? JSONNode.tree(of: code) : nil
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 14) {
                Text(language ?? "code")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                Spacer()
                Group {
                    if let alternative {
                        Button(alternative.title, action: alternative.action)
                    }
                    if tree?.isContainer == true {
                        Button(showsTree ? LocalizedStringKey("Show Code") : "Show Tree") { showsTree.toggle() }
                    }
                    Button("Copy") { Clipboard.copy(code) }
                }
                .buttonStyle(.clickable)
                .scaledFont(size: 12, weight: .medium)
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(minHeight: 28)
            }
            .padding(.horizontal, 12)
            .padding(.top, 4)
            if showsTree, let tree {
                JSONTreeView(root: tree)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    codeText
                        .fixedSize()
                        .padding(.horizontal, 12)
                        .padding(.bottom, 12)
                }
            }
        }
        .background(Theme.codeFill, in: RoundedRectangle(cornerRadius: 12))
    }

    private var isJSON: Bool {
        ["json", "jsonc", "json5", "geojson"].contains(language?.lowercased() ?? "")
    }

    /// On the Mac a text view, as the reply's words are, so the code selects by dragging and shows
    /// the I-beam; a `Text` there showed the arrow and took no drag.
    @ViewBuilder private var codeText: some View {
        #if os(macOS)
            // 13 pt at the default size, growing with the window's zoom as the message text does.
            MessageText(content: .code(code, size: 13 * messageSize / Theme.messageSize))
        #else
            Group {
                if let highlight = foundWords.highlight {
                    Text(highlight.marked(AttributedString(code)))
                } else {
                    Text(code)
                }
            }
            .scaledFont(size: 13 + messageSize - Theme.messageSize, design: .monospaced)
            .foregroundStyle(Theme.ink)
        #endif
    }
}

enum Clipboard {
    static func copy(_ text: String) {
        #if canImport(AppKit)
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
        #else
            UIPasteboard.general.string = text
        #endif
    }
}
