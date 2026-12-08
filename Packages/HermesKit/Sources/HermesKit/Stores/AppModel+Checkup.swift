import Foundation

/// Something missing on the gateway, with one thing to do about it: Settings › Gateway's "Worth
/// doing" and "You're in". Other features add their own cases.
public enum WorthDoing: Hashable, Sendable, Identifiable {
    /// The usual-bot plugin is missing, or older than this build's: no notifications with the app
    /// closed. `isUpdate` when it's there but older.
    case notifications(isUpdate: Bool)
    /// A newer Hermes, which Hermes can install itself.
    case hermesUpdate(version: String?, current: String?)
    /// The gateway answers only this Mac (a loopback address), so an iPhone can't connect.
    case thisMacOnly

    public var id: String {
        switch self {
        case .notifications: "notifications"
        case .hermesUpdate: "hermes-update"
        case .thisMacOnly: "this-mac-only"
        }
    }
}

/// How this device reaches the gateway.
public enum GatewayRoute: Sendable {
    case tailscale
    /// A loopback address: this Mac only.
    case thisMac
    /// A home or office network's own address.
    case network
    case internet
}

extension AppModel {
    /// What's missing on the gateway in use, most useful first. Empty while offline: nothing can be
    /// checked then. A row stays while its job runs or just finished, so its outcome shows.
    public var worthDoing: [WorthDoing] {
        guard isSignedIn, link.isOnline else { return [] }
        var rows: [WorthDoing] = []
        if needsPlugin || checkup.pluginProgress != nil {
            rows.append(.notifications(isUpdate: push.needsUpdate))
        }
        if let update = checkup.update, update.isOffered || checkup.updateProgress != nil {
            rows.append(.hermesUpdate(version: update.sourceVersion, current: update.currentVersion))
        } else if checkup.updateProgress != nil {
            rows.append(.hermesUpdate(version: nil, current: nil))
        }
        #if os(macOS)
            if activeGateway?.address.isLoopback == true { rows.append(.thisMacOnly) }
        #endif
        return rows
    }

    /// How many rows still want something done, for the mark on Settings › Gateway.
    public var worthDoingCount: Int {
        worthDoing.count { row in
            switch row {
            case .notifications: needsPlugin && checkup.pluginProgress?.isRunning != true
            case .hermesUpdate: checkup.update?.isOffered == true && checkup.updateProgress == nil
            case .thisMacOnly: true
            }
        }
    }

    /// Whether the iPhone can reach the gateway in use: anything but this Mac's own address. Until
    /// a real check from another device exists, that's all the Mac can tell.
    public var otherDevicesCanConnect: Bool { activeGateway?.address.isLoopback == false }

    /// How the gateway in use is reached, for the top of Settings › Gateway.
    public var gatewayRoute: GatewayRoute? {
        guard let address = activeGateway?.address else { return nil }
        if address.isTailnet { return .tailscale }
        if address.isLoopback { return .thisMac }
        if let host = address.baseURL.host(percentEncoded: false), GatewayAddress.isPrivate(host: host) {
            return .network
        }
        return .internet
    }

    /// The usual-bot plugin is missing or older than this build's.
    var needsPlugin: Bool {
        if checkup.isDemo { return checkup.demoNeedsPlugin }
        return push.phase == .notInstalled || push.needsUpdate
    }

    /// Shows "You're in" for a gateway just added, unless this device has shown it for that
    /// address before.
    func offerYoureIn(_ gateway: SavedGateway) {
        let key = "youreInShown"
        var shown = Set(defaults.stringArray(forKey: key) ?? [])
        let address = gateway.address.baseURL.absoluteString
        guard !shown.contains(address) else { return }
        shown.insert(address)
        defaults.set(Array(shown), forKey: key)
        youreIn = gateway.id
    }

    /// After a restart the app reconnects by itself; this reads what the restart changed.
    func gatewayCameBack() async {
        await push.refresh()
        await loadGatewayDetails()
    }

    #if DEBUG
        /// `--demo-youre-in`: the demo opens on "You're in" for its main gateway.
        public func showDemoYoureIn() {
            youreIn = activeGateway?.id
        }
    #endif
}
