import CoreGraphics
import Foundation
import ImageIO

/// A still of the Bot's screen (`display.thumbnail`): one JPEG at a time, read over the app's
/// socket, for the Bot's Machine page and the chat's "needs you" card. The live picture stays in
/// the screen's own window.
extension BotScreen {
    /// The chat can ask you to the Bot's computer: its screen is on, and the gateway has a still to
    /// show. A gateway without `display.thumbnail` shows none of it.
    public var offersHandoff: Bool { hasScreen && status?.running == true && offersStill == true }

    /// Reads one still. Hermes sends none while the screen is off, or while a person holds control
    /// (the picture could show what they type), so the last still stays up.
    public func refreshStill() async {
        guard !isDemo, let channel = channel() else { return }
        do {
            let reply = try await channel.call("display.thumbnail", params: ["profile": .string(profile)])
            offersStill = true
            if let url = reply["data_url"]?.stringValue, let image = Self.image(fromDataURL: url) {
                still = image
                stillDate = .now
            }
        } catch GatewayError.rpc(let code, _) where code == -32601 {
            offersStill = false
        } catch {}
    }

    /// Reads `display.status`, and whether the gateway has a still when that isn't known yet.
    public func refreshWithStill() async {
        await refresh()
        if offersStill == nil, hasScreen { await refreshStill() }
    }

    /// A still came into sight (`true`) or went (`false`). While any is in sight, one loop keeps
    /// them all fresh, so the card and the Machine page don't each ask.
    public func stillShown(_ shown: Bool) {
        stillViewers = max(0, stillViewers + (shown ? 1 : -1))
    }

    func stillViewersChanged() {
        if stillViewers == 0 {
            stillLoop?.cancel()
            stillLoop = nil
        } else if stillLoop == nil {
            stillLoopID += 1
            let id = stillLoopID
            stillLoop = Task {
                await keepStillFresh()
                if stillLoopID == id { stillLoop = nil }
            }
        }
    }

    /// Keeps the still fresh: now, then every 15 seconds while the screen is on. Ends when its task
    /// is cancelled. A screen that's off answers with no picture, which still says the gateway has
    /// stills. While the live picture is open, its newest frame is the still, at no cost.
    func keepStillFresh() async {
        while !Task.isCancelled, offersStill != false {
            if status == nil { await refresh() }
            if connection == .live, let frame {
                still = frame
                stillDate = .now
            } else if hasScreen, status?.running == true || offersStill == nil {
                await refreshStill()
            }
            // sleep-ok: a still, not the live picture; Hermes's own app reads one per change.
            try? await Task.sleep(for: .seconds(Self.stillInterval))
        }
    }

    static let stillInterval: Double = 15

    /// The picture in a `data:image/…;base64,` URL.
    static func image(fromDataURL url: String) -> CGImage? {
        guard url.hasPrefix("data:"), let comma = url.firstIndex(of: ","),
            url[..<comma].hasSuffix(";base64"),
            let data = Data(base64Encoded: String(url[url.index(after: comma)...]), options: .ignoreUnknownCharacters),
            let source = CGImageSourceCreateWithData(data as CFData, nil)
        else { return nil }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }
}
