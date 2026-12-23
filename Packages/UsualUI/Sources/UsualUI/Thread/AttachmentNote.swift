import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// The line under the message box's attachments. Every note takes the same height, the ✕ of a
/// problem included, so one taking another's place doesn't move the box; `keepsPlace` holds that
/// height with nothing to say.
struct AttachmentNote: View {
    enum Note {
        case info(String)
        /// Goes with its ✕, or with the next video added. `shorter`: other ways to say it,
        /// shortest last, for the first that fits in two lines.
        case problem(String, shorter: [String] = [])
    }

    let note: Note?
    var keepsPlace = false
    /// Mac: copies kept of dropped files that couldn't go, for Show in Finder.
    var kept: [URL] = []
    let dismiss: () -> Void
    /// The line's width: narrow, Show in Finder is its folder alone, so the words keep their room.
    @State private var width: CGFloat = .infinity

    var body: some View {
        if note != nil || keepsPlace {
            HStack(spacing: 6) {
                switch note {
                case .info(let text):
                    Text(text).foregroundStyle(Theme.secondaryInk)
                case .problem(let text, let shorter):
                    FirstFitting(lines: 2) {
                        let all = [text] + shorter
                        ForEach(Array(all.enumerated()), id: \.offset) { index, words in
                            // Each measured whole; only the last is cut, if even it doesn't fit.
                            Text(words).lineLimit(index == all.count - 1 ? 2 : nil).truncationMode(.middle)
                                .clipped()
                        }
                    }
                    .foregroundStyle(Theme.primary)
                    // First claim on the width, ahead of the spacer, so a sentence that fits beside
                    // the button stays on one line.
                    .layoutPriority(1)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text(text))
                    // With the row's spacing on each side, 12 pt between the words and Show in Finder.
                    Spacer(minLength: 0)
                    #if os(macOS)
                        if !kept.isEmpty {
                            Button {
                                NSWorkspace.shared.activateFileViewerSelecting(kept)
                            } label: {
                                if width < 440 {
                                    Image(systemName: "folder").zoomedFrame(width: 18, height: 18)
                                } else {
                                    Text("Show in Finder")
                                }
                            }
                            .buttonStyle(.clickable)
                            .foregroundStyle(Theme.secondaryInk)
                            .fixedSize()
                            .macTip("Show in Finder", hint: false)
                            .accessibilityLabel(Text("Show in Finder"))
                        }
                    #endif
                    Button(action: dismiss) {
                        Image(systemName: "xmark")
                            .zoomedFont(size: 10, weight: .bold)
                            .foregroundStyle(Theme.secondaryInk)
                            .zoomedFrame(width: 18, height: 18)
                            .contentShape(Rectangle())
                            .touchTarget(width: 18, height: 18)
                    }
                    .buttonStyle(.clickable)
                    .macTip("Dismiss", hint: false)
                    .accessibilityLabel(Text("Dismiss"))
                case nil:
                    Color.clear.accessibilityHidden(true)
                }
            }
            .scaledFont(size: 12)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
            .zoomedFrame(minHeight: 18, alignment: .leading)
            .padding(.horizontal, 8)
            .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
        }
    }
}

/// Shows the first of its texts that fits in `lines` lines at the width it's given, the last
/// one otherwise. The others are laid out at no size, so they don't show.
private struct FirstFitting: Layout {
    let lines: Int

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let index = chosen(proposal, subviews) else { return .zero }
        return subviews[index].sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let index = chosen(proposal, subviews)
        for (each, subview) in subviews.enumerated() {
            let size = each == index ? ProposedViewSize(width: bounds.width, height: nil) : .zero
            subview.place(at: bounds.origin, anchor: .topLeading, proposal: size)
        }
    }

    private func chosen(_ proposal: ProposedViewSize, _ subviews: Subviews) -> Int? {
        guard !subviews.isEmpty else { return nil }
        // One line's height: a text given all the width it wants.
        let line = subviews[0].sizeThatFits(.unspecified).height
        let most = line * CGFloat(lines) + 1
        let width = ProposedViewSize(width: proposal.width, height: nil)
        return subviews.indices.first { subviews[$0].sizeThatFits(width).height <= most } ?? subviews.count - 1
    }
}
