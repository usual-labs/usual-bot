import Foundation
import HermesKit
import Observation

/// What the ⌥Space panel can add from the screen, and only when you ask: a picture of the window
/// that was in front, a picture of an area you drag out, or the text selected in the front app.
public enum ScreenGrab: Sendable, CaseIterable {
    case frontWindow
    case area
    case selectedText

    /// What macOS has to allow first.
    public var permission: ScreenPermission { self == .selectedText ? .accessibility : .screenRecording }

    /// With ⌥⌘ in the panel, in menu order.
    public var key: Character {
        switch self {
        case .frontWindow: "1"
        case .area: "2"
        case .selectedText: "3"
        }
    }

    public static func forKey(_ key: String?) -> ScreenGrab? {
        allCases.first { key == String($0.key) }
    }
}

public enum ScreenPermission: Sendable {
    /// Pictures, through ScreenCaptureKit.
    case screenRecording
    /// The selected text, through the Accessibility API.
    case accessibility
}

public enum ScreenAccess: Sendable {
    case granted
    /// macOS hasn't asked yet: the panel says why before it does.
    case notAsked
    /// Asked, and not allowed (or not yet turned on in System Settings).
    case denied
}

/// A picture or text from the screen, waiting in the panel's message box until you send it.
/// Held in memory only: nothing is written to disk.
public struct ScreenClip: Identifiable, Equatable, Sendable {
    public enum Content: Equatable, Sendable {
        /// PNG.
        case picture(Data)
        case text(String)
    }

    public let id: UUID
    public let content: Content
    /// The app it came from, like "Safari"; `nil` for an area of the screen.
    public let source: String?

    public init(_ content: Content, source: String?) {
        id = UUID()
        self.content = content
        self.source = source
    }
}

/// Words for the panel when a grab didn't work.
public struct ScreenGrabFailure: LocalizedError, Sendable {
    public let message: String

    public init(_ message: String) { self.message = message }

    public var errorDescription: String? { message }
}

/// Takes from the screen. The app provides it on the Mac; the demo has a stand-in.
@MainActor public protocol ScreenGrabber: AnyObject {
    /// The app that was in front when the panel opened; `nil` when there was none.
    var frontAppName: String? { get }
    /// Called as the panel opens, before it's in front: remembers what was.
    func noteFrontApp()
    func access(_ permission: ScreenPermission) -> ScreenAccess
    /// Has macOS ask. `true` when it's allowed now.
    func requestAccess(_ permission: ScreenPermission) async -> Bool
    func openPrivacySettings(_ permission: ScreenPermission)
    /// `nil` when you cancelled. Throws `ScreenGrabFailure` with words to show.
    func grab(_ grab: ScreenGrab) async throws -> ScreenClip?
}

/// The panel's clips and what it's saying about them.
@MainActor @Observable public final class ScreenContext {
    public enum Status: Equatable {
        /// Before macOS asks: why it's about to.
        case explaining(ScreenGrab)
        case denied(ScreenPermission)
        case grabbing
        /// A grab didn't work, or a note about one that did.
        case problem(String)
    }

    public private(set) var clips: [ScreenClip] = []
    public private(set) var status: Status?
    public let grabber: any ScreenGrabber

    /// A room takes 8 files a message; the panel stops well before.
    nonisolated static let maxClips = 4
    /// A long selection is cut here, so a whole page doesn't fill the message.
    nonisolated static let maxTextLength = 20_000

    public init(grabber: any ScreenGrabber) {
        self.grabber = grabber
    }

    /// The app that was in front when the panel last opened, kept here so the menu redraws when
    /// it changes: the grabber isn't observed.
    public private(set) var frontAppName: String?

    /// As the panel opens, before it's in front.
    public func panelOpening() {
        grabber.noteFrontApp()
        frontAppName = grabber.frontAppName
    }

    public func add(_ grab: ScreenGrab) async {
        guard status != .grabbing else { return }
        guard clips.count < Self.maxClips else {
            status = .problem(
                String(
                    localized: "A quick message takes up to \(Self.maxClips) of these. Remove one to add another."))
            return
        }
        switch grabber.access(grab.permission) {
        case .granted: await take(grab)
        case .notAsked: status = .explaining(grab)
        case .denied: status = .denied(grab.permission)
        }
    }

    /// After the panel said why: macOS asks, and the grab goes ahead if it's allowed.
    public func askMacOS(for grab: ScreenGrab) async {
        status = nil
        if await grabber.requestAccess(grab.permission) {
            await take(grab)
        } else {
            status = .denied(grab.permission)
        }
    }

    public func openPrivacySettings(_ permission: ScreenPermission) {
        grabber.openPrivacySettings(permission)
    }

    public func dismissStatus() {
        if status != .grabbing { status = nil }
    }

    public func remove(_ id: ScreenClip.ID) {
        clips.removeAll { $0.id == id }
    }

    /// After the message went.
    public func clear() {
        clips = []
        if status != .grabbing { status = nil }
    }

    private func take(_ grab: ScreenGrab) async {
        status = .grabbing
        do {
            guard var clip = try await grabber.grab(grab) else {
                status = nil
                return
            }
            status = nil
            if case .text(let text) = clip.content, text.count > Self.maxTextLength {
                clip = ScreenClip(.text(String(text.prefix(Self.maxTextLength))), source: clip.source)
                status = .problem(
                    String(
                        localized:
                            "The selection is long, so only its first \(Self.maxTextLength) characters were added."
                    ))
            }
            clips.append(clip)
        } catch {
            status = .problem((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
        }
    }

    // MARK: - Sending

    /// The message and pictures to send: selected text goes in the message, quoted above what you
    /// wrote; pictures go as image attachments.
    nonisolated public static func message(_ text: String, clips: [ScreenClip]) -> (
        text: String, pictures: [Attachment]
    ) {
        var quotes: [String] = []
        var pictures: [Attachment] = []
        for clip in clips {
            switch clip.content {
            case .text(let selected):
                let body = selected.replacingOccurrences(of: "\r\n", with: "\n")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                guard !body.isEmpty else { continue }
                let quoted = body.split(separator: "\n", omittingEmptySubsequences: false)
                    .map { $0.isEmpty ? ">" : "> " + $0 }
                    .joined(separator: "\n")
                let heading =
                    clip.source.map { String(localized: "Selected in \($0):") } ?? String(localized: "Selected text:")
                quotes.append(heading + "\n" + quoted)
            case .picture(let data):
                pictures.append(Attachment(name: pictureName(clip.source, taken: pictures.map(\.name)), data: data))
            }
        }
        let question = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return ((quotes + (question.isEmpty ? [] : [question])).joined(separator: "\n\n"), pictures)
    }

    /// "Safari window.png", or "Screen area.png" for an area; a number when two would match.
    nonisolated static func pictureName(_ source: String?, taken: [String]) -> String {
        let base =
            source.map { String(localized: "\($0) window") }?
            .replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-") ?? String(localized: "Screen area")
        var name = base + ".png"
        var number = 2
        while taken.contains(name) {
            name = "\(base) \(number).png"
            number += 1
        }
        return name
    }
}
