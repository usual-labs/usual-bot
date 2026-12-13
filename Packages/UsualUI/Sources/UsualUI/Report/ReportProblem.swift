import CoreTransferable
import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Opens Report a Problem, with an error's code filled in. Set by `reportsProblems(model:)`;
/// where it isn't, an error shows its code and Copy without the link.
public struct ReportProblemAction {
    let open: @MainActor (ErrorCode?) -> Void

    public init(_ open: @escaping @MainActor (ErrorCode?) -> Void) {
        self.open = open
    }

    @MainActor public func callAsFunction(_ code: ErrorCode? = nil) { open(code) }
}

extension EnvironmentValues {
    @Entry public var reportProblem: ReportProblemAction?
}

extension View {
    /// Lets errors here open Report a Problem: the Mac's Report a Problem window, or a sheet over
    /// this view on iPhone, which takes a screenshot of the window first.
    public func reportsProblems(model: AppModel) -> some View {
        modifier(ReportsProblems(model: model))
    }
}

private struct ReportsProblems: ViewModifier {
    let model: AppModel
    #if os(macOS)
        @Environment(\.openWindow) private var openWindow

        func body(content: Content) -> some View {
            content.environment(
                \.reportProblem,
                ReportProblemAction { [openWindow] code in
                    ProblemReportWindow.ask(model, code: code)
                    openWindow(id: ProblemReportWindow.id)
                })
        }
    #else
        @State private var request: ReportRequest?

        func body(content: Content) -> some View {
            content
                .environment(
                    \.reportProblem,
                    ReportProblemAction { code in
                        // Before the sheet covers what the report is about.
                        request = ReportRequest(code: code, screenshot: WindowSnapshot.png(model))
                    }
                )
                .sheet(item: $request) { request in
                    NavigationStack {
                        ReportProblemView(model: model, request: request)
                            .toolbar {
                                ToolbarItem(placement: .topBarLeading) {
                                    Button(role: .close) { self.request = nil }
                                }
                            }
                    }
                    .tint(Theme.ink)
                    .appPreferences()
                }
        }
    #endif
}

/// An error's code, with Copy, and Report a Problem where errors can open it.
struct ErrorCodeLine: View {
    let code: ErrorCode
    @Environment(\.reportProblem) private var reportProblem
    @State private var copied = false

    var body: some View {
        HStack(spacing: 12) {
            Text(verbatim: code.rawValue)
                .scaledFont(size: 12, design: .monospaced)
                .foregroundStyle(Theme.secondaryInk)
                .textSelection(.enabled)
                .accessibilityLabel(Text("Error code \(code.rawValue)"))
            Button(copied ? "Copied" : "Copy") {
                ReportPasteboard.copy(code.rawValue)
                copied = true
            }
            .accessibilityLabel(copied ? Text("Copied") : Text("Copy error code"))
            if let reportProblem {
                Button("Report a Problem…") { reportProblem(code) }
                    .accessibilityHint(Text("Opens a report with this code, for you to read before sending"))
            }
        }
        .scaledFont(size: 12)
        .buttonStyle(.clickable(.borderless))
        .foregroundStyle(Theme.ink)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}

/// Report a Problem…, for Settings › About.
struct ReportProblemButton: View {
    @Environment(\.reportProblem) private var reportProblem

    var body: some View {
        if let reportProblem {
            Button("Report a Problem…") { reportProblem() }
                .foregroundStyle(Theme.ink)
                .accessibilityHint(Text("Shows everything a report would include, for you to read before sending"))
        }
    }
}

enum ReportPasteboard {
    @MainActor static func copy(_ text: String) {
        #if os(macOS)
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
        #else
            UIPasteboard.general.string = text
        #endif
    }
}

/// The app's own window as a PNG, for a report: on the Mac the window in front (a chat in its own
/// window, Settings), else the main one; on iPhone the window in front. Only this app's pixels, so
/// it needs no screen-recording permission. None while the app is locked: the window shows only the
/// lock's cover.
enum WindowSnapshot {
    @MainActor static func png(_ model: AppModel) -> Data? {
        guard !model.lock.isLocked else { return nil }
        #if os(macOS)
            // Not the report's own window, nor a panel such as ⌥Space.
            let shown = { (window: NSWindow) in
                window.isVisible && !(window is NSPanel)
                    && window.identifier?.rawValue.hasPrefix(ProblemReportWindow.id) != true
            }
            guard
                let window = NSApp.keyWindow.flatMap({ shown($0) ? $0 : nil })
                    ?? NSApp.windows.first(where: { $0.identifier?.rawValue.hasPrefix("main") == true && shown($0) }),
                let view = window.contentView?.superview ?? window.contentView,
                let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds)
            else { return nil }
            view.cacheDisplay(in: view.bounds, to: bitmap)
            return bitmap.representation(using: .png, properties: [:])
        #else
            // The app's own window, never the lock's cover above it (`LockCover`).
            let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows).filter { !$0.isHidden && $0.windowLevel == .normal }
            guard let window = windows.first(where: \.isKeyWindow) ?? windows.first else { return nil }
            let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: false)
            }
            return image.pngData()
        #endif
    }
}

/// The report as a file for Share and Save: its text, or the screenshot.
struct ReportFile: Transferable {
    let data: Data
    let isImage: Bool

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .plainText) { $0.data }
            .suggestedFileName("Usual Bot problem report.txt")
            .exportingCondition { !$0.isImage }
        DataRepresentation(exportedContentType: .png) { $0.data }
            .suggestedFileName("Usual Bot window.png")
            .exportingCondition { $0.isImage }
    }
}
