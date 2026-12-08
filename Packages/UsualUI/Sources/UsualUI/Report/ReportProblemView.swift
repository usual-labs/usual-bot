import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Report a Problem: what happened in the user's words, a screenshot of the window if they add
/// it, and everything else that goes with it, shown in full. The app sends nothing itself: the
/// user shares, saves or copies the report, or opens a GitHub issue to read and submit there.
struct ReportProblemView: View {
    let model: AppModel
    /// The error the report was opened from.
    let code: ErrorCode?
    let screenshot: Data?

    @State private var whatHappened = ""
    @State private var includesScreenshot = false
    @State private var picture: Image?
    @State private var report: ProblemReport?
    @State private var copied = false
    #if os(macOS)
        @State private var saved: ReportFile?
        @State private var saving = false
    #endif
    @Environment(\.openURL) private var openURL

    var body: some View {
        Form {
            Section {
                TextEditor(text: $whatHappened)
                    .textInputTint()
                    .frame(minHeight: 90)
                    .accessibilityLabel(Text("What happened"))
            } header: {
                Text("What happened")
            } footer: {
                Text("What you did, and what you expected instead. This goes as you write it.")
            }
            screenshotSection
            included
            leftOut
            send
        }
        .formStyle(.grouped)
        .thinScroller()
        .navigationTitle(Text("Report a Problem"))
        .task(id: code) { report = await model.problemReport(code: code) }
        .task(id: screenshot) { picture = screenshot.flatMap(Self.image) }
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
        #if os(macOS)
            .fileExporter(
                isPresented: $saving, item: saved, contentTypes: [saved?.isImage == true ? .png : .plainText],
                defaultFilename: saved?.isImage == true ? "Usual Bot window.png" : "Usual Bot problem report.txt"
            ) { _ in }
        #endif
    }

    @ViewBuilder private var screenshotSection: some View {
        if let picture {
            Section {
                Toggle("Include this screenshot", isOn: $includesScreenshot)
                picture
                    .resizable()
                    .scaledToFit()
                    .frame(maxHeight: 220)
                    .frame(maxWidth: .infinity)
                    .opacity(includesScreenshot ? 1 : 0.4)
                    .accessibilityLabel(Text("Screenshot of the window"))
                    .accessibilityValue(includesScreenshot ? Text("Included") : Text("Not included"))
            } header: {
                Text("Screenshot")
            } footer: {
                Text(
                    "It shows what was in the window, chats included, and goes as it is: nothing is taken out of it. Share and Save include it; a GitHub issue doesn't."
                )
            }
        }
    }

    private var included: some View {
        Section {
            if let report {
                ForEach(report.sections) { section in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(section.title)
                            .scaledFont(size: 13, weight: .semibold)
                            .foregroundStyle(Theme.ink)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(Array(section.lines.enumerated()), id: \.offset) { _, line in
                            Text(verbatim: line)
                                .scaledFont(size: 12, design: .monospaced)
                                .foregroundStyle(Theme.secondaryInk)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .textSelection(.enabled)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        } header: {
            Text("What's included")
        } footer: {
            Text("This is all of it, besides your words and the screenshot if you include it.")
        }
    }

    private var leftOut: some View {
        Section("What's left out") {
            Label("Messages, Bot and chat names, and file names", systemImage: "text.bubble")
            Label("Your gateway's address: only what kind of address it is", systemImage: "network")
            Label("Sign-in tokens, and anything that identifies a chat, a reply or a device", systemImage: "key")
        }
        .foregroundStyle(Theme.ink)
    }

    private var send: some View {
        Section {
            ShareLink(
                items: files,
                preview: { file in
                    SharePreview(file.isImage ? "Usual Bot window" : "Usual Bot problem report")
                }
            ) {
                Label("Share…", systemImage: "square.and.arrow.up")
            }
            #if os(macOS)
                Button("Save Report…", systemImage: "square.and.arrow.down") {
                    saved = ReportFile(data: Data(text.utf8), isImage: false)
                    saving = true
                }
                if includesScreenshot, let screenshot {
                    Button("Save Screenshot…", systemImage: "photo") {
                        saved = ReportFile(data: screenshot, isImage: true)
                        saving = true
                    }
                }
            #endif
            Button(copied ? "Copied" : "Copy Report", systemImage: "doc.on.doc") {
                ReportPasteboard.copy(text)
                copied = true
            }
            Button("Open a GitHub Issue…", systemImage: "arrow.up.right.square") {
                if let url = report?.issueURL(whatHappened: whatHappened) { openURL(url) }
            }
            .accessibilityHint(Text("Opens a new issue in the browser, filled in, for you to read and submit"))
        } header: {
            Text("Send it yourself")
        } footer: {
            Text(
                "Nothing leaves this device until you choose here. A GitHub issue is public: anyone can read it. Usual Bot is an independent app, not made by Nous Research, so report Hermes's own problems to Hermes."
            )
        }
        .disabled(report == nil)
        .foregroundStyle(Theme.ink)
    }

    private var text: String {
        report?.text(whatHappened: whatHappened) ?? ""
    }

    private var files: [ReportFile] {
        var files = [ReportFile(data: Data(text.utf8), isImage: false)]
        if includesScreenshot, let screenshot { files.append(ReportFile(data: screenshot, isImage: true)) }
        return files
    }

    private static func image(_ data: Data) -> Image? {
        #if os(macOS)
            NSImage(data: data).map(Image.init(nsImage:))
        #else
            UIImage(data: data).map(Image.init(uiImage:))
        #endif
    }
}

#if os(macOS)
    /// The Mac's Report a Problem window, from Help, the menu bar item, About in Settings, and an
    /// error's Report link (`model.requestedReport`), whose code it fills in. It takes its
    /// screenshot from the main window each time it's asked.
    public struct ProblemReportWindow: View {
        /// The window's scene ID, for `openWindow`.
        public static let id = "report-problem"

        let model: AppModel
        @State private var code: ErrorCode?
        @State private var screenshot: Data?

        public init(model: AppModel) {
            self.model = model
        }

        public var body: some View {
            ReportProblemView(model: model, code: code, screenshot: screenshot)
                .appPreferences()
                .zoomedFrame(minWidth: 460, minHeight: 520)
                .onAppear {
                    if !adopt(model.requestedReport) { screenshot = snapshot() }
                }
                .onChange(of: model.requestedReport) { _, request in adopt(request) }
                // Opened while locked (the menu bar item), it takes the window once unlocked.
                .onChange(of: model.lock.isLocked) { _, locked in
                    if !locked, screenshot == nil { screenshot = snapshot() }
                }
        }

        /// Takes an error's request: its code, and the main window as it is now.
        @discardableResult private func adopt(_ request: ReportRequest?) -> Bool {
            guard let request else { return false }
            code = request.code
            screenshot = request.screenshot ?? snapshot()
            model.requestedReport = nil
            return true
        }

        /// The main window, unless the lock covers it.
        private func snapshot() -> Data? {
            model.lock.isLocked ? nil : WindowSnapshot.png()
        }
    }
#endif
