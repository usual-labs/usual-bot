#if os(macOS)
    import AppKit
    import SwiftUI

    /// The button at the start of the panel's message box: add the front window, an area, or the
    /// selected text. Nothing is taken until you pick one.
    struct ScreenGrabMenu: View {
        let screen: ScreenContext

        var body: some View {
            Menu {
                item(.frontWindow, frontWindowTitle, symbol: "macwindow")
                    .disabled(screen.frontAppName == nil)
                item(.area, String(localized: "Pick an Area"), symbol: "rectangle.dashed")
                item(.selectedText, String(localized: "Selected Text"), symbol: "text.cursor")
                    .disabled(screen.frontAppName == nil)
            } label: {
                Image(systemName: "plus.viewfinder")
                    .zoomedFont(size: 16)
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .fixedSize()
            .disabled(screen.status == .grabbing)
            .tip("Add what's on screen", hint: false)
            .accessibilityLabel(Text("Add what's on screen"))
        }

        private var frontWindowTitle: String {
            screen.frontAppName.map { String(localized: "\($0) Window") } ?? String(localized: "Front Window")
        }

        private func item(_ grab: ScreenGrab, _ title: String, symbol: String) -> some View {
            Button {
                Task { await screen.add(grab) }
            } label: {
                Label(title, systemImage: symbol)
            }
            // Shown in the menu; the panel itself answers them while the menu is closed.
            .keyboardShortcut(KeyEquivalent(grab.key), modifiers: [.command, .option])
        }
    }

    /// The clips above the message box. Clicking one shows it here, in the panel, with Remove: a
    /// popover would take the keyboard, and the panel closes when it loses it.
    struct ScreenClipChips: View {
        let screen: ScreenContext
        @State private var shownID: ScreenClip.ID?

        var body: some View {
            if !screen.clips.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(screen.clips) { clip in
                                ScreenClipChip(clip: clip, isShown: clip.id == shownID) {
                                    shownID = shownID == clip.id ? nil : clip.id
                                }
                            }
                        }
                        .padding(.horizontal, 22)
                    }
                    if let clip = screen.clips.first(where: { $0.id == shownID }) {
                        ScreenClipPreview(
                            clip: clip,
                            remove: {
                                shownID = nil
                                screen.remove(clip.id)
                            },
                            done: { shownID = nil })
                    }
                }
                .padding(.top, 12)
                .accessibilityElement(children: .contain)
                .accessibilityLabel(Text("Added from the screen"))
            }
        }
    }

    private struct ScreenClipChip: View {
        let clip: ScreenClip
        let isShown: Bool
        let toggle: () -> Void

        @State private var thumbnail: NSImage?

        var body: some View {
            Button(action: toggle) {
                HStack(spacing: 8) {
                    switch clip.content {
                    case .picture:
                        Group {
                            if let thumbnail {
                                Image(nsImage: thumbnail).resizable().scaledToFill()
                            } else {
                                Theme.selection
                            }
                        }
                        .zoomedFrame(width: 36, height: 28)
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                    case .text:
                        Image(systemName: "text.quote")
                            .zoomedFont(size: 13)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    Text(Self.title(clip))
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .zoomedFrame(maxWidth: 180, alignment: .leading)
                        .fixedSize(horizontal: true, vertical: false)
                }
                .padding(.leading, 6)
                .padding(.trailing, 10)
                .zoomedFrame(height: 36)
                .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 10))
                .overlay(
                    RoundedRectangle(cornerRadius: 10).strokeBorder(isShown ? Theme.ink : .clear, lineWidth: 1.5)
                )
                .contentShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.clickable)
            .accessibilityLabel(Text(Self.accessibilityName(clip)))
            .accessibilityHint(isShown ? Text("Hides it") : Text("Shows it before you send"))
            .accessibilityAddTraits(isShown ? .isSelected : [])
            .task(id: clip.id) {
                if case .picture(let data) = clip.content { thumbnail = NSImage(data: data) }
            }
        }

        static func title(_ clip: ScreenClip) -> String {
            switch clip.content {
            case .picture: clip.source.map { String(localized: "\($0) window") } ?? String(localized: "Screen area")
            case .text(let text): firstLine(text)
            }
        }

        static func accessibilityName(_ clip: ScreenClip) -> String {
            switch clip.content {
            case .picture:
                clip.source.map { String(localized: "Picture of the \($0) window") }
                    ?? String(localized: "Picture of an area of the screen")
            case .text(let text):
                clip.source.map { String(localized: "Text selected in \($0): \(firstLine(text))") }
                    ?? String(localized: "Selected text: \(firstLine(text))")
            }
        }

        static func firstLine(_ text: String) -> String {
            text.split(whereSeparator: \.isNewline).first.map {
                String($0).trimmingCharacters(in: .whitespaces)
            } ?? ""
        }
    }

    /// What a clip holds, before it goes.
    private struct ScreenClipPreview: View {
        let clip: ScreenClip
        let remove: () -> Void
        let done: () -> Void

        @State private var image: NSImage?

        var body: some View {
            VStack(alignment: .leading, spacing: 10) {
                switch clip.content {
                case .picture(let data):
                    Group {
                        if let image {
                            Image(nsImage: image).resizable().scaledToFit()
                        } else {
                            ProgressView()
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: 220)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text(ScreenClipChip.accessibilityName(clip)))
                    .task(id: clip.id) { image = NSImage(data: data) }
                case .text(let text):
                    ScrollView {
                        Text(text)
                            .scaledFont(size: 13)
                            .foregroundStyle(Theme.ink)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(maxHeight: 160)
                    .fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 10) {
                    Text("Sent only with your message, to your gateway.")
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                    Spacer(minLength: 8)
                    Button("Remove", role: .destructive, action: remove)
                        .buttonStyle(.clickable(.bordered))
                    Button("Done", action: done)
                        .buttonStyle(.clickable(.bordered))
                }
            }
            .padding(12)
            .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 16)
        }
    }

    /// Under the message box: why macOS is about to ask, how to turn a permission on, or what went
    /// wrong. Each has a way out.
    struct ScreenContextStatus: View {
        let screen: ScreenContext

        var body: some View {
            if let status = screen.status {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    switch status {
                    case .grabbing:
                        ProgressView().controlSize(.small)
                        Text("Adding from the screen…")
                        Spacer(minLength: 8)
                    case .explaining(let grab):
                        Text(Self.why(grab))
                        Spacer(minLength: 8)
                        Button("Not Now") { screen.dismissStatus() }
                            .buttonStyle(.clickable)
                            .foregroundStyle(Theme.ink)
                        Button("Continue") { Task { await screen.askMacOS(for: grab) } }
                            .buttonStyle(.clickable(.bordered))
                    case .denied(let permission):
                        Text(Self.howToAllow(permission))
                        Spacer(minLength: 8)
                        Button("Open System Settings") { screen.openPrivacySettings(permission) }
                            .buttonStyle(.clickable(.bordered))
                        close
                    case .problem(let problem):
                        Text(problem)
                        Spacer(minLength: 8)
                        close
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .zoomedFont(size: 12.5)
                .foregroundStyle(Theme.secondaryInk)
                .padding(.horizontal, 26)
                .padding(.bottom, 12)
            }
        }

        private var close: some View {
            Button {
                screen.dismissStatus()
            } label: {
                Image(systemName: "xmark").zoomedFont(size: 10, weight: .bold)
            }
            .buttonStyle(.clickable)
            .macTip("Dismiss", hint: false)
            .accessibilityLabel(Text("Dismiss"))
        }

        static func why(_ grab: ScreenGrab) -> String {
            switch grab.permission {
            case .screenRecording:
                String(
                    localized:
                        "To add a picture, macOS asks to let Usual Bot record the screen. It takes one only when you ask, and sends it only to your gateway."
                )
            case .accessibility:
                String(
                    localized:
                        "To add the text you selected, macOS asks to let Usual Bot use Accessibility. It reads the selection only when you ask."
                )
            }
        }

        static func howToAllow(_ permission: ScreenPermission) -> String {
            switch permission {
            case .screenRecording:
                String(
                    localized:
                        "Screen Recording is off for Usual Bot. Turn it on in System Settings › Privacy & Security › Screen & System Audio Recording, then try again. macOS may ask to reopen Usual Bot first."
                )
            case .accessibility:
                String(
                    localized:
                        "Accessibility is off for Usual Bot. Turn it on in System Settings › Privacy & Security › Accessibility, then try again."
                )
            }
        }

        /// What VoiceOver says as the status changes.
        static func announcement(_ status: ScreenContext.Status?) -> String? {
            switch status {
            case .explaining(let grab): why(grab)
            case .denied(let permission): howToAllow(permission)
            case .problem(let problem): problem
            case .grabbing, nil: nil
            }
        }
    }
#endif
