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

    /// Whether the app is far enough along for the watchers: it has drawn a frame. Before that
    /// (`UsualBotApp.init`) `NSApp` is nil and `UIApplication.shared` isn't there yet, so a
    /// watcher that asks either traps. Tests that only `install` start ready.
    private(set) static var appReady = true
    /// What the watchers should hear once the app is ready.
    private static var heldOn: Bool?
    #if os(iOS)
        private static var launching: (any NSObjectProtocol)?
        private static var launchDefaults = UserDefaults.standard
    #endif

    /// At launch, before anything is traced: hooks the views in, then starts recording if Settings
    /// left it on. The recorder and the stall watch start now; the watchers that ask the app or
    /// its windows (frames, input, active state) start at the first frame.
    public static func start(model: AppModel, defaults: UserDefaults = .standard) {
        #if os(iOS)
            let readable = ProtectedPreferences.readable()
        #else
            let readable = true
        #endif
        start(model: model, defaults: defaults, readable: readable, center: .default)
    }

    /// `readable`: whether this launch can read its preferences yet. An iPhone launched in the
    /// background before its first unlock (a notification) can't, and reads recording as off, so
    /// `restore` waits for `ProtectedPreferences.becameReadable` on `center`. Until then nothing
    /// reads or writes the switch or the launch guard.
    static func start(model: AppModel, defaults: UserDefaults, readable: Bool, center: NotificationCenter) {
        install(model: model)
        appReady = false
        launchFinished = false
        if let waitingForUnlock { center.removeObserver(waitingForUnlock) }
        waitingForUnlock = nil
        if readable {
            CrashReports.start(defaults: defaults)
            Diagnostics.restore(settings: headerSettings, defaults: defaults)
        } else {
            unlockDefaults = defaults
            waitingForUnlock = center.addObserver(
                forName: ProtectedPreferences.becameReadable, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated { restoreAfterUnlock(center: center) }
            }
        }
        // The first frame drawn after launch.
        FrameMark.afterCommit { launched(defaults: defaults) }
        #if os(iOS)
            // A launch into the background (a notification's action) draws no frame, and isn't a
            // launch that failed to start.
            launchDefaults = defaults
            launching = NotificationCenter.default.addObserver(
                forName: UIApplication.didFinishLaunchingNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    if let launching { NotificationCenter.default.removeObserver(launching) }
                    launching = nil
                    // Not yet: with scenes, every launch is still in the background here, and its
                    // scene connects and comes to the front after. The next turn knows.
                    DispatchQueue.main.async { MainActor.assumeIsolated { launchedInBackground() } }
                }
            }
        #endif
    }

    /// Set while `restore` waits for the first unlock.
    private static var waitingForUnlock: (any NSObjectProtocol)?
    /// The launch finished starting (a frame, or a launch into the background) while `restore`
    /// waited: the guard it sets is cleared as soon as recording has started.
    private static var launchFinished = false
    private static var unlockDefaults = UserDefaults.standard

    private static func restoreAfterUnlock(center: NotificationCenter) {
        guard let waitingForUnlock else { return }
        let defaults = unlockDefaults
        center.removeObserver(waitingForUnlock)
        self.waitingForUnlock = nil
        CrashReports.start(defaults: defaults)
        Diagnostics.restore(settings: headerSettings, defaults: defaults)
        CrashReports.retryPastPayloads()
        if launchFinished {
            Diagnostics.launched(defaults: defaults)
            CrashReports.launched()
        }
    }

    #if os(iOS)
        private static func launchedInBackground() {
            let app = UIApplication.shared
            let front = app.connectedScenes.contains {
                $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive
            }
            guard app.applicationState == .background, !front, !appReady else { return }
            Diagnostics.launchState = "background"
            if Diagnostics.launchOpener == "unknown" { Diagnostics.launchOpener = "checkin" }
            launchFinished = true
            // Not while the preferences can't be read: `restoreAfterUnlock` clears the guard.
            guard waitingForUnlock == nil else { return }
            Diagnostics.launched(defaults: launchDefaults)
            CrashReports.launched()
            // Written now: the app may be suspended within seconds, before the recorder's own
            // write, and the reader tells this launch from one that died.
            Trace.verbose("launch.background")
            Diagnostics.flush()
        }
    #endif

    /// The first frame: the app and a window exist. The launch finished starting.
    static func launched(defaults: UserDefaults = .standard) {
        Trace.first("launch.first_frame")
        launchFinished = true
        if Diagnostics.launchState == "unknown" { Diagnostics.launchState = "active" }
        if Diagnostics.launchOpener == "unknown" { Diagnostics.launchOpener = "person" }
        if waitingForUnlock == nil {
            Diagnostics.launched(defaults: defaults)
            CrashReports.launched()
        }
        guard !appReady else { return }
        appReady = true
        if let on = heldOn {
            heldOn = nil
            apply(on)
        }
    }

    /// Recording started or stopped: the watchers hear it now, or at the first frame.
    private static func watchersHear(_ on: Bool) {
        guard appReady else {
            heldOn = on
            return
        }
        apply(on)
    }

    private static func apply(_ on: Bool) {
        FrameWatch.shared.isOn = on
        if on {
            lastCounts = PerfCounts.now
            InputWatch.shared.start()
            MotionWatch.start()
        } else {
            InputWatch.shared.stop()
            MotionWatch.stop()
        }
        watchActive(on)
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
        Diagnostics.watchers.append { on in watchersHear(on) }
        Diagnostics.moving = { FrameWatch.shared.poke() }
        Diagnostics.untilFrame = { name, fields in
            FrameMark.untilFrame(name, from: CACurrentMediaTime()) { fields }
        }
        Diagnostics.aroundStall = { FrameWatch.shared.writeRingSoon() }
        Diagnostics.stallCounts = {
            let built = BuiltTranscripts.sizes.values.map(\.built).max() ?? 0
            return (built, PerfCounts.rowBodies)
        }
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
    }

    /// What the views hold that could grow the longer the app runs: the caches' sizes (Markdown's
    /// two generations), decoded images' bytes and the windows open. Counts only.
    static var heldCounts: String {
        let markdown = MarkdownBlock.cacheSizes
        let detected = DetectedText.cacheSizes
        // A sample can come at a stall during launch, before there's an app to ask.
        var windows = 0
        if appReady {
            #if os(macOS)
                windows = NSApp.windows.count(where: \.isVisible)
            #else
                windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                    .reduce(0) { $0 + $1.windows.count(where: { !$0.isHidden }) }
            #endif
        }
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
            activeObservers.append(
                center.addObserver(
                    forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
                ) { _ in
                    MainActor.assumeIsolated { Diagnostics.phase("background") }
                })
            activeObservers.append(
                center.addObserver(
                    forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main
                ) { _ in
                    MainActor.assumeIsolated { Diagnostics.phase("inactive") }
                })
        #endif
        for (name, active) in [(became, true), (resigned, false)] {
            activeObservers.append(
                center.addObserver(forName: name, object: nil, queue: .main) { _ in
                    MainActor.assumeIsolated {
                        Diagnostics.appActive(active)
                    }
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
    /// times the frames of its transition. On the Mac it's a window of its own, which stays open
    /// behind the main one: a stall's context names it (`window=`) only while it's key.
    public func diagnosticsName(_ name: String) -> some View {
        modifier(DiagnosticsName(name: name))
    }
}

private struct DiagnosticsName: ViewModifier {
    let name: String
    #if os(macOS)
        @Environment(\.appearsActive) private var isKey
    #endif

    func body(content: Content) -> some View {
        content
            .onAppear {
                #if os(macOS)
                    Trace.verbose("ui.sheet", "name=\(name)")
                    Diagnostics.window(name, key: isKey)
                #else
                    Diagnostics.sheet(name, open: true)
                #endif
                FrameWatch.shared.poke()
            }
            .onDisappear {
                #if os(macOS)
                    Trace.verbose("ui.sheet_close", "name=\(name)")
                    Diagnostics.window(name, key: false)
                #else
                    Diagnostics.sheet(name, open: false)
                #endif
                FrameWatch.shared.poke()
            }
            #if os(macOS)
                .onChange(of: isKey) { _, key in Diagnostics.window(name, key: key) }
            #endif
    }
}

/// Zoom and text size changes, for the window.
private struct DiagnosticsZoom: ViewModifier {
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
    }
}

/// "Slow moment marked" for a moment, and to VoiceOver: no alert. Where "Finding the message…"
/// shows (`findingNotice`): over the chat, under its name on the Mac.
private struct DiagnosticsNote: ViewModifier {
    let marks: Int
    @State private var shows = false

    func body(content: Content) -> some View {
        content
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
            .task(id: marks) {
                guard marks > 0 else { return }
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
    func diagnosticsZoom() -> some View {
        modifier(DiagnosticsZoom())
    }

    func diagnosticsNote(_ marks: Int) -> some View {
        modifier(DiagnosticsNote(marks: marks))
    }
}
