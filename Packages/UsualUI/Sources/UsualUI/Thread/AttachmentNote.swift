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
        /// Goes with its ✕, or with the next video added.
        case problem(String)
    }

    let note: Note?
    var keepsPlace = false
    /// Mac: copies kept of dropped files that couldn't go, for Show in Finder.
    var kept: [URL] = []
    let dismiss: () -> Void

    var body: some View {
        if note != nil || keepsPlace {
            HStack(spacing: 6) {
                switch note {
                case .info(let text):
                    Text(text).foregroundStyle(Theme.secondaryInk)
                case .problem(let text):
                    Text(text).foregroundStyle(Theme.primary)
                    Spacer(minLength: 0)
                    #if os(macOS)
                        if !kept.isEmpty {
                            Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting(kept) }
                                .buttonStyle(.clickable)
                                .foregroundStyle(Theme.secondaryInk)
                                .fixedSize()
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
        }
    }
}
