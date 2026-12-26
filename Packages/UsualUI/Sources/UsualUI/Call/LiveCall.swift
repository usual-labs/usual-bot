import AVFoundation
import HermesKit
import Observation
import SwiftUI
import WebKit
import os

/// What the call tray shows and controls, whichever engine runs the call.
@MainActor
protocol CallEngine: AnyObject, Observable {
    var thread: ChatThread { get }
    var phase: VoiceCall.Phase { get }
    var transcript: [VoiceCall.Line] { get }
    /// Your words as they're recognised, before they join the transcript.
    var heard: String { get }
    var levels: [Double] { get }
    var muted: Bool { get set }
    func start() async
    func end()
}

extension VoiceCall: CallEngine {}

/// A call through GPT-Live, OpenAI's full-duplex voice model, which hands real work to Hermes: it
/// listens and talks at once (speak over it to cut in), and when you ask for something it
/// delegates; the delegation becomes an ordinary turn in this chat and Hermes's reply is what it
/// says. The media runs in WebKit's WebRTC in a hidden web view (`live-call.html`, speaking the
/// session's dialect through `live-wire.js`); the gateway opens the session with its own OpenAI
/// key, ChatGPT sign-in or Nous account.
@MainActor
@Observable
final class LiveCall: CallEngine {
    private(set) var phase = VoiceCall.Phase.starting
    private(set) var transcript: [VoiceCall.Line] = []
    /// GPT-Live transcribes both sides into the transcript as it goes.
    let heard = ""
    private(set) var levels = [Double](repeating: 0, count: 14)
    var muted = false {
        didSet { run("setMuted(\(muted))") }
    }

    let thread: ChatThread
    /// Kept in the view hierarchy by the call tray: WebKit plays and records only from a web view
    /// that's on screen.
    @ObservationIgnored let webView: WKWebView
    @ObservationIgnored private let bridge = LiveBridge()
    @ObservationIgnored private let service: VoiceLiveService
    @ObservationIgnored private let profile: String
    /// The delegation Hermes is answering.
    @ObservationIgnored private var delegation: Delegation?
    @ObservationIgnored private var watch: Task<Void, Never>?
    /// Native watchdog: the page posts `heartbeat` while the call is live.
    @ObservationIgnored private var pageWatch: Task<Void, Never>?
    @ObservationIgnored private var lastPageBeat: Date?
    /// Tests move this; production uses the clock.
    @ObservationIgnored var now: () -> Date = { Date() }
    /// Seconds without a heartbeat before the call ends. The page posts every few seconds.
    static let pageSilence: TimeInterval = 15
    @ObservationIgnored private var speaking = false
    @ObservationIgnored private var events = LiveTrace.Events()
    /// The gateway session to end at hang-up (Nous credits), until it's asked for once.
    @ObservationIgnored private var releaseID: String?
    #if DEBUG
        /// Tests wait here instead of the system microphone prompt, and never reach real hardware.
        @ObservationIgnored var permissionForTesting: (() async -> Bool)?
    #endif

    init(thread: ChatThread, profile: String, service: VoiceLiveService) {
        self.thread = thread
        self.profile = profile
        self.service = service
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        #if os(iOS)
            configuration.allowsInlineMediaPlayback = true
        #endif
        configuration.userContentController.add(bridge, name: "live")
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: configuration)
        webView.uiDelegate = bridge
        webView.navigationDelegate = bridge
        bridge.call = self
    }

    func start() async {
        guard phase == .starting else { return }
        let allowed: Bool
        #if DEBUG
            if let permissionForTesting {
                allowed = await permissionForTesting()
            } else {
                RealHardware.reach("microphone (LiveCall.start)")
                allowed = await AVAudioApplication.requestRecordPermission()
            }
        #else
            RealHardware.reach("microphone (LiveCall.start)")
            allowed = await AVAudioApplication.requestRecordPermission()
        #endif
        // Hung up while the prompt was up: don't open the page, the session or the microphone.
        guard phase == .starting else { return }
        guard allowed else {
            phase = .failed(String(localized: "Turn on the microphone for Usual Bot in Settings › Privacy."))
            return
        }
        #if os(iOS)
            // The agent's voice from the loudspeaker (or headphones), not the earpiece.
            try? AVAudioSession.sharedInstance().setCategory(
                .playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try? AVAudioSession.sharedInstance().setActive(true)
        #endif
        guard let page = Self.page() else {
            phase = .failed(String(localized: "The call couldn't start."))
            return
        }
        // A secure origin, so WebKit allows the microphone; nothing is loaded from it.
        webView.loadHTMLString(page, baseURL: URL(string: "https://call.usualbot.invalid/"))
    }

    /// The call page with its wire translation inlined, so it loads as one document.
    nonisolated static func page() -> String? {
        guard let page = resource("live-call", "html"), let wire = resource("live-wire", "js") else { return nil }
        return page.replacingOccurrences(of: "/* live-wire.js */", with: wire)
    }

    nonisolated static func resource(_ name: String, _ type: String) -> String? {
        Bundle.module.url(forResource: name, withExtension: type)
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    }

    func end() {
        // Always tell the page to close: a start that finished after the first hang-up can still
        // load it, and a second `end` used to return without doing that.
        run("close()")
        guard phase != .ended else { return }
        if case .failed = phase {} else { phase = .ended }
        watch?.cancel()
        pageWatch?.cancel()
        release()
        // The page reports `closed` when the session is gone; drop the bridge after a grace period
        // either way, so the web view and this call can go.
        Task { [webView, bridge] in
            try? await Task.sleep(for: .seconds(16))
            webView.configuration.userContentController.removeScriptMessageHandler(forName: "live")
            bridge.call = nil
        }
        CallAudioSession.deactivate()
    }

    // MARK: From the page

    fileprivate func pageLoaded() {
        // The page can finish loading after hang-up: `start()` returns once the HTML is handed
        // over, and End may already have run.
        guard phase != .ended else {
            run("close()")
            return
        }
        if case .failed = phase {
            run("close()")
            return
        }
        run("start()")
        heardPage()
    }

    fileprivate func received(_ message: [String: Any]) {
        guard let type = message["type"] as? String else { return }
        switch type {
        case "offer":
            guard let sdp = message["sdp"] as? String else { return }
            Task { await exchange(sdp) }
        case "started":
            if phase == .starting { phase = .listening }
            heardPage()
        case "heartbeat":
            heardPage()
        case "level":
            let mic = message["mic"] as? Double ?? 0
            speaking = message["speaking"] as? Bool ?? false
            levels = Array(levels.dropFirst()) + [muted || speaking ? 0 : mic]
            if phase == .listening, speaking {
                phase = .speaking
            } else if phase == .speaking, !speaking {
                phase = delegation == nil ? .listening : .thinking
            }
        case "transcript":
            guard let text = message["text"] as? String, !text.isEmpty else { return }
            let fromYou = message["speaker"] as? String == "user"
            if let last = transcript.last, last.fromYou == fromYou {
                transcript[transcript.count - 1].text += text
            } else {
                transcript.append(VoiceCall.Line(fromYou: fromYou, text: text.trimmingCharacters(in: .whitespaces)))
            }
        case "delegation":
            guard let id = message["id"] as? String else { return }
            delegate(id, prompt: message["prompt"] as? String ?? "", context: message["context"] as? String ?? "")
        case "error":
            let code = Self.identifier(message["code"])
            let kind = Self.identifier(message["kind"])
            let rejected = Self.identifier(message["rejected"])
            let fatal = message["fatal"] as? Bool ?? false
            let ends = Self.identifier(message["ends"])
            Trace.event(
                "live.error",
                Trace.fields("code=\(code)", "kind=\(kind)", "rejected=\(rejected)", "fatal=\(fatal)"))
            let reason = message["message"] as? String ?? ""
            Self.log.error("GPT-Live: \(reason, privacy: .public)")
            // Fatal only for a sign-in or limit error before words: after that the call carries on.
            guard fatal else { return }
            fail(Self.liveErrorText(ends: ends, reason: reason))
        case "event":
            let type = Self.identifier(message["event"])
            if events.record(type) { Trace.event("live.event", "type=\(type)") }
        case "state":
            Trace.event("live.state", LiveTrace.state(message))
        case "stats":
            Trace.event("live.stats", LiveTrace.stats(message, events: events))
        case "silent":
            Trace.event("live.silent", "protocol=\(Self.identifier(message["protocol"]))")
            fail(
                String(
                    localized:
                        "GPT-Live connected but isn't answering. Choose another engine in call settings, or call again."
                ))
        case "unsupported":
            Trace.event("live.unsupported", "protocol=\(Self.identifier(message["protocol"]))")
            fail(
                String(
                    localized:
                        "This Hermes uses a voice protocol Usual Bot doesn't know. Update Usual Bot, or choose another engine in call settings."
                ))
        case "failed":
            let name = message["name"] as? String ?? ""
            phase = .failed(
                name == "NotAllowedError"
                    ? String(localized: "Turn on the microphone for Usual Bot in Settings › Privacy.")
                    : String(localized: "The call couldn't start: \(message["message"] as? String ?? "")"))
            run("close()")
        case "closed":
            let reason = message["reason"] as? String ?? ""
            Self.log.notice("GPT-Live closed: \(reason, privacy: .public)")
            watch?.cancel()
            pageWatch?.cancel()
            release()
            CallAudioSession.deactivate()
            if case .failed = phase { return }  // already says why
            if phase != .ended, reason != "close_requested" {
                phase = .failed(
                    CallAway.isAway
                        ? CallAway.endedWhileLocked
                        : String(localized: "The call ended (\(reason))."))
            }
        case "micmuted", "micended":
            // WebKit mutes a web view's microphone when the view is hidden unless `audio` is in
            // UIBackgroundModes. If the page still reports it, the call can't carry on.
            fail(CallAway.endedWhileLocked)
            CallAudioSession.deactivate()
        default:
            break
        }
    }

    /// The app, not the page, asks the gateway for the session: the page never sees the sign-in.
    private func exchange(_ offer: String) async {
        do {
            // The model and voice the gateway will use, for the trace only: the session answer doesn't say.
            async let status = try? service.status(profile: profile)
            let answer = try await service.answer(offer: offer, history: thread.liveHistory(), profile: profile)
            releaseID = answer.releaseID
            let described = await status
            Trace.event(
                "live.session",
                Trace.fields(
                    "protocol=\(Self.identifier(answer.wireProtocol ?? "live"))",
                    "model=\(Self.identifier(described?.model))", "voice=\(Self.identifier(described?.voice))"))
            // Hung up while the gateway opened it: a session on Nous credits is still ended.
            if phase == .ended {
                release()
                return
            }
            if case .failed = phase {
                release()
                return
            }
            run(
                "answer(\(Self.literal(answer.sdp)), \(Self.literal(answer.wireProtocol ?? "")), \(Self.literal(answer.greeting)))"
            )
        } catch {
            guard phase != .ended else { return }
            if case .failed = phase { return }
            phase = .failed(String(localized: "GPT-Live couldn't start: \(AppModel.describe(error))"))
            run("close()")
        }
    }

    /// The page is still running: start the silence limit from now.
    func heardPage() {
        lastPageBeat = now()
        guard pageWatch == nil else { return }
        pageWatch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                self?.checkPage()
            }
        }
    }

    /// Ends the call if the page has posted nothing for `pageSilence`.
    func checkPage() {
        guard phase != .ended else { return }
        if case .failed = phase { return }
        guard let lastPageBeat, now().timeIntervalSince(lastPageBeat) >= Self.pageSilence else { return }
        fail(CallAway.endedWhileLocked)
    }

    /// WebKit killed the page: it cannot post that the call ended.
    func pageDied() { fail(CallAway.endedWhileLocked) }

    /// The call can't go on: says why, ends it, and leaves the engine choice to the person.
    private func fail(_ message: String) {
        if case .failed = phase { return }
        guard phase != .ended else { return }
        phase = .failed(message)
        watch?.cancel()
        pageWatch?.cancel()
        run("close()")
        release()
        CallAudioSession.deactivate()
    }

    private func release() {
        guard let id = releaseID else { return }
        releaseID = nil
        Task { [service, profile] in await service.release(id, profile: profile) }
    }

    // MARK: Delegations

    /// GPT-Live wants Hermes: your last words become a turn in this chat, and the reply is fed
    /// back for the voice to say as it streams.
    private func delegate(_ id: String, prompt: String, context: String) {
        watch?.cancel()
        phase = speaking ? .speaking : .thinking
        Task {
            await thread.delegate(prompt, spokenContext: context)
            // Your words are the last item now; the reply follows them.
            delegation = Delegation(id: id, replyStart: thread.state.items.count)
            watch = Task { [weak self] in
                while !Task.isCancelled {
                    guard let self, self.feedReply() else { return }
                    try? await Task.sleep(for: .milliseconds(200))
                }
            }
        }
    }

    /// One look at the reply: says its new sentences, and tool progress meanwhile. `false` once
    /// the turn is over.
    private func feedReply() -> Bool {
        guard var current = delegation else { return false }
        let running = thread.state.isRunning
        if let tool = currentTool(from: current.replyStart), tool != current.tool {
            current.tool = tool
            run("think(\(Self.literal(current.id)), \(Self.literal("Hermes is working: \(tool). Not done yet.")))")
        }
        // Whole sentences while it streams, the rest when the turn ends; code and file lines stay unsaid.
        let sentences = current.reader.sentences(in: replyText(from: current.replyStart), final: !running)
        if !sentences.isEmpty {
            current.said = true
            run("speak(\(Self.literal(current.id)), \(Self.literal(sentences.joined(separator: " "))))")
        }
        guard !running else {
            delegation = current
            return true
        }
        if !current.said {
            run(
                "think(\(Self.literal(current.id)), \(Self.literal("Hermes finished that request without a spoken result.")))"
            )
        }
        delegation = nil
        if phase == .thinking { phase = .listening }
        return false
    }

    private func replyText(from start: Int) -> String {
        let items = thread.state.items
        var parts: [String] = []
        if start < items.count {
            for item in items[start...] {
                if case .assistant(let text) = item.content { parts.append(text) }
            }
        }
        if !thread.state.draft.isEmpty { parts.append(thread.state.draft) }
        return parts.joined(separator: "\n\n")
    }

    private func currentTool(from start: Int) -> String? {
        let items = thread.state.items
        guard start < items.count, case .activity(let steps) = items.last?.content,
            let step = steps.last(where: { $0.state == .running })
        else { return nil }
        return step.name
    }

    // MARK: To the page

    private func run(_ script: String) {
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    /// What a GPT-Live call says when a sign-in or limit error ends it before words.
    nonisolated static func liveErrorText(ends: String, reason: String) -> String {
        ends == "limit"
            ? String(
                localized:
                    "GPT-Live's limit is reached (\(reason)). Try again later, or choose another engine in call settings."
            )
            : String(
                localized:
                    "GPT-Live couldn't sign in (\(reason)). Sign in again, or choose another engine in call settings."
            )
    }

    /// A vendor's code or event type for `Trace`: an identifier, never words.
    nonisolated static func identifier(_ value: Any?) -> String {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789._-")
        let kept = String(((value as? String) ?? "").lowercased().unicodeScalars.filter(allowed.contains)).prefix(48)
        return kept.isEmpty ? "none" : String(kept)
    }

    /// A Swift string as a JavaScript string literal.
    private static func literal(_ text: String) -> String {
        guard let data = try? JSONEncoder().encode(text), let json = String(data: data, encoding: .utf8) else {
            return "\"\""
        }
        return json
    }

    private static let log = Logger(subsystem: "UsualBot", category: "call")
}

/// A request GPT-Live handed to Hermes: where the reply starts in the chat and how much of it
/// the voice has been given.
private struct Delegation {
    let id: String
    let replyStart: Int
    var reader = SpokenReply()
    var said = false
    var tool: String?
}

/// WebKit's delegate for the call page: messages, the microphone and the page load. Weak to the
/// call, so the web view's controller doesn't keep it alive.
private final class LiveBridge: NSObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    weak var call: LiveCall?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        MainActor.assumeIsolated { call?.received(body) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        MainActor.assumeIsolated { call?.pageLoaded() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        MainActor.assumeIsolated { call?.pageDied() }
    }

    /// The page may use the microphone (the app already has the person's permission); never the camera.
    func webView(
        _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
        decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void
    ) {
        decisionHandler(type == .microphone ? .grant : .deny)
    }
}

/// Holds the call's web view in the view hierarchy, where WebKit lets it play and record.
struct LiveCallHost: View {
    let webView: WKWebView

    var body: some View {
        Host(webView: webView).frame(width: 1, height: 1).opacity(0.01).accessibilityHidden(true)
    }

    #if os(macOS)
        private struct Host: NSViewRepresentable {
            let webView: WKWebView
            func makeNSView(context: Context) -> WKWebView { webView }
            func updateNSView(_ view: WKWebView, context: Context) {}
        }
    #else
        private struct Host: UIViewRepresentable {
            let webView: WKWebView
            func makeUIView(context: Context) -> WKWebView { webView }
            func updateUIView(_ view: WKWebView, context: Context) {}
        }
    #endif
}
