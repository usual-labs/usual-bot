import Foundation

/// Asks for the Report a Problem form: from Help, About, the menu bar, or an error's Report link,
/// which fills in its code. The window shows the form and clears it.
public struct ReportRequest: Equatable, Sendable, Identifiable {
    public let id = UUID()
    public let code: ErrorCode?
    /// The app's window as it looked when asked, as a PNG, for the user to add or leave out. The
    /// iPhone takes it before the form covers the screen; the Mac takes it from the main window.
    public let screenshot: Data?

    public init(code: ErrorCode? = nil, screenshot: Data? = nil) {
        self.code = code
        self.screenshot = screenshot
    }
}

extension AppModel {
    /// What a report says about this app, device, gateway and connection now, and the last
    /// `minutes` of `Trace`, private details removed. Ready at once: the gateway's Hermes version
    /// is the Machine tab's, or `version` once `reportedHermesVersion()` has read it.
    public func problemReport(
        code: ErrorCode?, version: String? = nil, minutes: Int = 5, now: Date = .now
    ) -> ProblemReport {
        let app = ProblemReport.appVersion
        var report = ProblemReport(
            appVersion: app.version, build: app.build, system: ProblemReport.system, device: ProblemReport.device,
            gateway: nil, connection: connectionForReport(now: now), errorCode: code, events: [], minutes: minutes)
        if isDemo {
            report.gateway = activeGateway.map { gatewayForReport($0.address, version: "0.23.6") }
            report.events = ProblemReport.events(Self.demoTrace(now: now), now: now)
            return report
        }
        report.events = ProblemReport.events(Trace.recent(within: TimeInterval(minutes * 60), now: now), now: now)
        guard isSignedIn, let gateway = auth?.gateway else { return report }
        report.gateway = gatewayForReport(gateway, version: version ?? gatewayDetails?.version)
        return report
    }

    /// The gateway's Hermes version from its public status, for a report the Machine tab hasn't
    /// read it for. Gives up after a few seconds: a slow gateway is often why there's a report.
    public func reportedHermesVersion() async -> String? {
        if let known = gatewayDetails?.version { return known }
        guard !isDemo, link.isOnline, let gateway = auth?.gateway else { return nil }
        let http = http
        let read = Task { try? await GatewayStatus.fetch(gateway, http: http).version }
        let limit = Task {
            try? await Task.sleep(for: .seconds(4))
            read.cancel()
        }
        defer { limit.cancel() }
        return await read.value
    }

    /// The gateway in general terms: what kind of address, its Hermes, its protocol and the
    /// optional calls this connection knows it takes. Nothing that names it.
    func gatewayForReport(_ gateway: GatewayAddress, version: String?) -> [String] {
        var lines = [String(localized: "Address: \(ReportRedaction.address(gateway))")]
        if let version = version.flatMap(RoutineFeatures.parts) {
            lines.append(String(localized: "Hermes \(version.map(String.init).joined(separator: "."))"))
        } else {
            lines.append(String(localized: "Hermes version not known"))
        }
        switch link {
        case .online(.canonical): lines.append(String(localized: "Connected through the Webapp"))
        case .online(.legacy): lines.append(String(localized: "Connected through the dashboard"))
        case .connecting, .offline: break
        }
        var calls: [String] = []
        if reportsActivity || isDemo { calls.append("client.activity") }
        let roomMethods: [String] = isDemo ? ["groups.context", "groups.continue"] : Array(roomCalls?.methods ?? [])
        calls += roomMethods.filter { ReportRedaction.isDotted($0, firstWordIn: ReportRedaction.keptMethods) }.sorted()
        lines.append(
            calls.isEmpty
                ? String(localized: "Optional calls: none known on this connection")
                : String(localized: "Optional calls: \(calls.joined(separator: ", "))"))
        switch push.phase {
        case .ready:
            let version = push.pluginVersion.flatMap(RoutineFeatures.parts).map {
                $0.map(String.init).joined(separator: ".")
            }
            lines.append(String(localized: "usual-bot plugin \(version ?? "of an unknown version")"))
        case .notInstalled:
            lines.append(String(localized: "No usual-bot plugin"))
        default:
            if isDemo { lines.append(String(localized: "usual-bot plugin \(UsualPlugin.version)")) }
        }
        return lines
    }

    /// The connection in a line, with the last drop's code: the link's own words can name the
    /// gateway, so they stay out.
    func connectionForReport(now: Date) -> String {
        guard isSignedIn else { return String(localized: "Not signed in") }
        let code = link.isOnline ? nil : linkCode.map { " (\($0.rawValue))" }
        let state: String
        if !hasNetwork {
            state = String(localized: "This device has no network")
        } else {
            switch link {
            case .online: state = String(localized: "Online")
            case .connecting: state = String(localized: "Connecting")
            case .offline:
                let minutes = offlineSince.map { max(0, Int(now.timeIntervalSince($0) / 60)) } ?? 0
                state =
                    minutes < 1
                    ? String(localized: "Offline for under a minute") : String(localized: "Offline for \(minutes) min")
            }
        }
        return state + (code ?? "")
    }

    /// Made-up `Trace` lines for the demo's report, with the chat tags, turn IDs and words a real
    /// one could carry, so the form shows them taken out.
    static func demoTrace(now: Date) -> [Trace.Line] {
        let lines: [(TimeInterval, String)] = [
            (262, "launch.start version=1.4 build=99"),
            (260, "connect.socket ms=84"),
            (259, "connect ms=212 attempt=0 ok"),
            (205, "turn.submit chat=fdee430d id=7f3a91 bytes=412"),
            (204, "turn.accepted chat=fdee430d id=7f3a91 ms=96 ok"),
            (190, "turn.first_text chat=fdee430d origin=here ms=1405"),
            (151, "rpc ms=2210 method=session.history waiting=0 ok"),
            (121, "link.dropped attempt=0 reason=timedOut retry_ms=300"),
            (120, "link.dropped attempt=1 reason=Can't reach 100.101.102.103 for Ada"),
            (118, "link.online attempt=1 offline_ms=1820 dialect=canonical"),
            (32, "upload kind=image bytes=482113 sent_bytes=642817 ms=1302"),
        ]
        return lines.map { Trace.Line(at: now.addingTimeInterval(-$0.0), text: $0.1) }
    }
}
