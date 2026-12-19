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
    /// What asked: the error the report was opened from, and the window then. Each new one reads
    /// the report again.
    let request: ReportRequest

    @State private var whatHappened = ""
    @State private var includesScreenshot = false
    @State private var picture: Image?
    @State private var report: ProblemReport?
    @State private var copied = false
    /// The report was too long for a GitHub link, so it was copied for pasting there.
    @State private var copiedForIssue = false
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
                Text("What you did and what you expected. It goes as you wrote it.")
            }
            screenshotSection
            included
            leftOut
            send
        }
        .formStyle(.grouped)
        .thinScroller()
        .navigationTitle(Text("Report a Problem"))
        .task(id: request.id) {
            // At once, so Share and Copy work while a slow gateway is asked its version.
            report = model.problemReport(code: request.code)
            copiedForIssue = false
            if report?.gateway != nil, let version = await model.reportedHermesVersion() {
                report = model.problemReport(code: request.code, version: version)
            }
        }
        .task(id: request.id) { picture = request.screenshot.flatMap(Self.image) }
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
                #if os(iOS)
                    // Dimmed, a screenshot of a dark screen looked the same as when it goes.
                    if includesScreenshot {
                        picture
                            .resizable()
                            .scaledToFit()
                            .frame(maxHeight: 220)
                            .frame(maxWidth: .infinity)
                            .accessibilityLabel(Text("Screenshot of the screen"))
                    }
                #else
                    picture
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 220)
                        .frame(maxWidth: .infinity)
                        .opacity(includesScreenshot ? 1 : 0.4)
                        .accessibilityLabel(Text("Screenshot of the window"))
                        .accessibilityValue(includesScreenshot ? Text("Included") : Text("Not included"))
                #endif
            } header: {
                Text("Screenshot")
            } footer: {
                #if os(iOS)
                    Text(
                        "It shows the screen, chats included, with nothing taken out. Share and Save include it; a GitHub issue doesn't."
                    )
                #else
                    Text(
                        "It shows the window, chats included, with nothing taken out. Share and Save include it; a GitHub issue doesn't."
                    )
                #endif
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
            Text("That's all of it, besides your words and the screenshot.")
        }
    }

    private var leftOut: some View {
        Section("What's left out") {
            Label("Your messages, and the names of Bots, chats and files", systemImage: "text.bubble")
            Label("Your gateway's address. Only its kind is sent.", systemImage: "network")
            Label("Sign-in tokens, and IDs of chats, replies and devices", systemImage: "key")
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
                if includesScreenshot, let screenshot = request.screenshot {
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
                guard let issue = report?.issue(whatHappened: whatHappened) else { return }
                if !issue.carriesReport { ReportPasteboard.copy(text) }
                copiedForIssue = !issue.carriesReport
                openURL(issue.url)
            }
            .accessibilityHint(Text("Opens a filled-in issue in your browser to read and submit"))
        } header: {
            Text("Send it yourself")
        } footer: {
            VStack(alignment: .leading, spacing: 6) {
                if copiedForIssue {
                    Text("Too long for a link, so it's copied. Paste it into the issue.")
                        .foregroundStyle(Theme.ink)
                }
                Text(
                    "Nothing leaves this device until you choose here. A GitHub issue puts the report in its link, so GitHub and your browser history get it before you submit, and anyone can read it after. Usual Bot isn't made by Nous Research: report Hermes's own problems to Hermes."
                )
            }
        }
        .disabled(report == nil)
        .foregroundStyle(Theme.ink)
    }

    private var text: String {
        report?.text(whatHappened: whatHappened) ?? ""
    }

    private var files: [ReportFile] {
        var files = [ReportFile(data: Data(text.utf8), isImage: false)]
        if includesScreenshot, let screenshot = request.screenshot {
            files.append(ReportFile(data: screenshot, isImage: true))
        }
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
    /// error's Report link. Each of them asks through `ask(_:code:)` before opening it, so a window
    /// already open reads the report again, with the code and the window then.
    public struct ProblemReportWindow: View {
        /// The window's scene ID, for `openWindow`.
        public static let id = "report-problem"

        let model: AppModel
        @State private var request = ReportRequest()

        public init(model: AppModel) {
            self.model = model
        }

        /// Asks for a report: `code` when an error asked, and the window in front as it is now.
        public static func ask(_ model: AppModel, code: ErrorCode? = nil) {
            model.requestedReport = ReportRequest(code: code, screenshot: WindowSnapshot.png(model))
        }

        public var body: some View {
            ReportProblemView(model: model, request: request)
                .appPreferences()
                .zoomedFrame(minWidth: 460, minHeight: 520)
                .onAppear {
                    // Opened by macOS itself, say restored after a relaunch, without an ask.
                    if !adopt(model.requestedReport) { request = ReportRequest(screenshot: WindowSnapshot.png(model)) }
                }
                .onChange(of: model.requestedReport) { _, asked in adopt(asked) }
                // Asked while locked (the menu bar item), it takes the window once unlocked.
                .onChange(of: model.lock.isLocked) { _, locked in
                    if !locked, request.screenshot == nil {
                        request = ReportRequest(code: request.code, screenshot: WindowSnapshot.png(model))
                    }
                }
        }

        @discardableResult private func adopt(_ asked: ReportRequest?) -> Bool {
            guard let asked else { return false }
            request = asked
            model.requestedReport = nil
            return true
        }
    }
#endif
