import HermesKit
import QuartzCore
import SwiftUI

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// The views' part of Settings › Diagnostics (`Diagnostics` in HermesKit): frames, input, the
/// views' counts in each sample, and the names of sheets and panels as they open.
@MainActor public enum DiagnosticsUI {
    private static var lastCounts = PerfCounts.now

    private static var installed = false

    /// At launch, before anything is traced: hooks the views in, then starts recording if Settings
    /// left it on.
    public static func start(model: AppModel) {
        install(model: model)
        Diagnostics.restore(settings: headerSettings)
        // The first frame drawn after launch.
        FrameMark.afterCommit { Trace.first("launch.first_frame") }
    }

    #if DEBUG
        /// Settings › General's Diagnostics section on its own, for stills.
        public static func settingsSection(usage: Diagnostics.Usage) -> some View {
            Form { DiagnosticsSection(usage: usage) }.formStyle(.grouped)
        }
    #endif

    /// What each diagnostics file's first line says of the settings: zoom or text size, and the
    /// theme chosen (`ui.appearance` lines say which it turned out to be).
    private static let headerSettings: @Sendable () -> [String: String] = {
        let defaults = UserDefaults.standard
        var settings = ["theme": defaults.string(forKey: AppPreferences.appearanceKey) ?? "system"]
        #if os(macOS)
            let zoom = defaults.object(forKey: Zoom.key) as? Int ?? Zoom.actualSize
            settings["zoom"] = Zoom.percent(zoom)
        #else
            settings["text_size"] = String(defaults.integer(forKey: AppPreferences.textSizeKey))
        #endif
        return settings
    }

    /// The hooks alone, once: tests record without the app's settings.
    static func install(model: AppModel) {
        guard !installed else { return }
        installed = true
        Diagnostics.watchers.append { on in
            FrameWatch.shared.isOn = on
            if on {
                lastCounts = PerfCounts.now
                InputWatch.shared.start()
            } else {
                InputWatch.shared.stop()
            }
        }
        Diagnostics.moving = { FrameWatch.shared.poke() }
        Diagnostics.untilFrame = { name, fields in
            FrameMark.untilFrame(name, from: CACurrentMediaTime()) { fields }
        }
        Diagnostics.aroundStall = { FrameWatch.shared.writeRingSoon() }
        Diagnostics.sampleFields = { [weak model] in
            let now = PerfCounts.now
            let ran = now - lastCounts
            lastCounts = now
            let loaded = model?.loadedRows ?? (chats: 0, rows: 0)
            return Trace.fields(
                "row_bodies=\(ran.rowBodies)", "hidden_rows=\(ran.hiddenRowBodies)", "texts=\(ran.texts)",
                "hidden_texts=\(ran.hiddenTexts)", "measures=\(ran.measures)",
                "hidden_measures=\(ran.hiddenMeasures)", "kept=\(PerfCounts.keptChats)",
                "chats_loaded=\(loaded.chats)", "rows=\(loaded.rows)",
                BuiltTranscripts.fields(Array(BuiltTranscripts.sizes.values)), model?.heldCounts ?? "", heldCounts)
        }
        Diagnostics.watchers.append { on in watchActive(on) }
    }

    /// What the views hold that could grow the longer the app runs: the caches' sizes (Markdown's
    /// two generations), decoded images' bytes and the windows open. Counts only.
    static var heldCounts: String {
        let markdown = MarkdownBlock.cacheSizes
        let detected = DetectedText.cacheSizes
        #if os(macOS)
            let windows = NSApp.windows.count(where: \.isVisible)
        #else
            let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .reduce(0) { $0 + $1.windows.count(where: { !$0.isHidden }) }
        #endif
        return Trace.fields(
            "md_newer=\(markdown.newer)", "md_older=\(markdown.older)", "detected=\(detected.found)",
            "marked=\(detected.marked)", "audio=\(KnownAudio.cacheSize)", "json=\(JSONNode.cacheSize)",
            "image_kb=\(DecodedImages.shared.bytes / 1024)", "windows=\(windows)")
    }

    private static var activeObservers: [any NSObjectProtocol] = []

    /// The stall watch's watchdog runs only while the app is active (`Diagnostics.appActive`).
    private static func watchActive(_ on: Bool) {
        let center = NotificationCenter.default
        for observer in activeObservers { center.removeObserver(observer) }
        activeObservers = []
        guard on else { return }
        #if os(macOS)
            let became = NSApplication.didBecomeActiveNotification
            let resigned = NSApplication.didResignActiveNotification
            let isActive = NSApp.isActive
        #else
            let became = UIApplication.didBecomeActiveNotification
            let resigned = UIApplication.willResignActiveNotification
            let isActive = UIApplication.shared.applicationState == .active
        #endif
        for (name, active) in [(became, true), (resigned, false)] {
            activeObservers.append(
                center.addObserver(forName: name, object: nil, queue: .main) { _ in
                    MainActor.assumeIsolated { Diagnostics.appActive(active) }
                })
        }
        Diagnostics.appActive(isActive)
    }
}

extension View {
    /// `diagnosticsName` for a sheet or panel shown by a flag: a line as `isOn` changes.
    func diagnosticsSheet(_ name: String, isOn: Bool) -> some View {
        onChange(of: isOn) { _, open in
            Diagnostics.sheet(name, open: open)
            FrameWatch.shared.poke()
        }
    }

    /// Names this sheet, panel or window for diagnostics while it's on screen (`ui.sheet`), and
    /// times the frames of its transition.
    public func diagnosticsName(_ name: String) -> some View {
        onAppear {
            Diagnostics.sheet(name, open: true)
            FrameWatch.shared.poke()
        }
        .onDisappear {
            Diagnostics.sheet(name, open: false)
            FrameWatch.shared.poke()
        }
    }
}

/// "Slow moment marked", at the top of the window for a moment, and to VoiceOver: no alert.
private struct DiagnosticsNote: ViewModifier {
    let model: AppModel
    @State private var shows = false
    #if os(macOS)
        @AppStorage(Zoom.key) private var zoom = Zoom.actualSize
    #else
        @AppStorage(AppPreferences.textSizeKey) private var textSize = 0
    #endif

    func body(content: Content) -> some View {
        content
            #if os(macOS)
                .onChange(of: zoom) {
                    Trace.verbose("ui.zoom", "percent=\(Zoom.percent(zoom).filter(\.isNumber))")
                }
            #else
                .onChange(of: textSize) { Trace.verbose("ui.zoom", "text_size=\(textSize)") }
            #endif
            .overlay(alignment: .top) {
                if shows {
                    Text("Slow moment marked")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.ink)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .glassEffect(.regular, in: Capsule())
                        .padding(.top, FindingNotice.top)
                        .transition(.opacity)
                        .allowsHitTesting(false)
                }
            }
            .animation(.smooth(duration: 0.2), value: shows)
            .task(id: model.markedMoments) {
                guard model.markedMoments > 0 else { return }
                shows = true
                AccessibilityNotification.Announcement(String(localized: "Slow moment marked")).post()
                try? await Task.sleep(for: .seconds(2))
                // A newer mark restarted this wait.
                guard !Task.isCancelled else { return }
                shows = false
            }
    }
}

extension View {
    func diagnosticsNote(_ model: AppModel) -> some View {
        modifier(DiagnosticsNote(model: model))
    }
}
