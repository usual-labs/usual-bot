import Foundation
import HermesKit
import Testing

@testable import UsualUI

@MainActor
struct ScreenContextTests {
    @Test func selectedTextIsQuotedAboveTheQuestion() {
        let clip = ScreenClip(.text("First line\r\n\r\nThird line\n"), source: "Safari")
        let (text, pictures) = ScreenContext.message("  What does this mean? ", clips: [clip])
        #expect(text == "Selected in Safari:\n> First line\n>\n> Third line\n\nWhat does this mean?")
        #expect(pictures.isEmpty)
    }

    @Test func picturesGoAsImagesAndCanGoAlone() {
        let data = Data([1, 2, 3])
        let clips = [
            ScreenClip(.picture(data), source: "Safari"), ScreenClip(.picture(data), source: "Safari"),
            ScreenClip(.picture(data), source: nil),
        ]
        let (text, pictures) = ScreenContext.message("", clips: clips)
        #expect(text.isEmpty)
        #expect(pictures.map(\.name) == ["Safari window.png", "Safari window 2.png", "Screen area.png"])
        #expect(pictures.allSatisfy { $0.kind == .image })
    }

    @Test func anEmptySelectionAddsNothing() {
        let (text, _) = ScreenContext.message("Hi", clips: [ScreenClip(.text(" \n "), source: nil)])
        #expect(text == "Hi")
    }

    @Test func pictureNamesDontCarryPathCharacters() {
        #expect(ScreenContext.pictureName("A/B: C", taken: []) == "A-B- C window.png")
    }

    @Test func thePanelSaysWhyBeforeMacOSAsks() async {
        let grabber = FakeGrabber(access: .notAsked)
        let screen = ScreenContext(grabber: grabber)
        await screen.add(.frontWindow)
        #expect(screen.status == .explaining(.frontWindow))
        #expect(grabber.requests.isEmpty)
        #expect(screen.clips.isEmpty)

        await screen.askMacOS(for: .frontWindow)
        #expect(grabber.requests == [.screenRecording])
        #expect(screen.status == nil)
        #expect(screen.clips.count == 1)
    }

    @Test func refusedSaysHowToAllow() async {
        let grabber = FakeGrabber(access: .notAsked, allows: false)
        let screen = ScreenContext(grabber: grabber)
        await screen.add(.selectedText)
        await screen.askMacOS(for: .selectedText)
        #expect(screen.status == .denied(.accessibility))
        #expect(screen.clips.isEmpty)

        grabber.current = .denied
        screen.dismissStatus()
        await screen.add(.selectedText)
        #expect(screen.status == .denied(.accessibility))
    }

    @Test func cancellingAddsNothingAndSaysNothing() async {
        let grabber = FakeGrabber(access: .granted)
        grabber.cancels = true
        let screen = ScreenContext(grabber: grabber)
        await screen.add(.area)
        #expect(screen.clips.isEmpty)
        #expect(screen.status == nil)
    }

    @Test func aLongSelectionIsCutWithANote() async {
        let grabber = FakeGrabber(access: .granted)
        grabber.text = String(repeating: "a", count: ScreenContext.maxTextLength + 10)
        let screen = ScreenContext(grabber: grabber)
        await screen.add(.selectedText)
        guard case .text(let text)? = screen.clips.first?.content else {
            Issue.record("No text was added")
            return
        }
        #expect(text.count == ScreenContext.maxTextLength)
        if case .problem? = screen.status {} else { Issue.record("No note about the cut") }
    }

    @Test func itStopsAtTheLimit() async {
        let screen = ScreenContext(grabber: FakeGrabber(access: .granted))
        for _ in 0..<(ScreenContext.maxClips + 1) { await screen.add(.frontWindow) }
        #expect(screen.clips.count == ScreenContext.maxClips)
        if case .problem? = screen.status {} else { Issue.record("No note about the limit") }
    }

    @Test func theFrontAppIsReadAsThePanelOpens() {
        let grabber = FakeGrabber(access: .granted)
        let screen = ScreenContext(grabber: grabber)
        #expect(screen.frontAppName == nil)
        screen.panelOpening()
        #expect(screen.frontAppName == "Notes")
        grabber.front = "Mail"
        screen.panelOpening()
        #expect(screen.frontAppName == "Mail")
    }

    @Test func shortcutsFollowTheMenu() {
        #expect(ScreenGrab.forKey("1") == .frontWindow)
        #expect(ScreenGrab.forKey("2") == .area)
        #expect(ScreenGrab.forKey("3") == .selectedText)
        #expect(ScreenGrab.forKey("4") == nil)
        #expect(ScreenGrab.forKey(nil) == nil)
    }
}

@MainActor
private final class FakeGrabber: ScreenGrabber {
    var current: ScreenAccess
    let allows: Bool
    var cancels = false
    var text = "Selected"
    var requests: [ScreenPermission] = []

    init(access: ScreenAccess, allows: Bool = true) {
        current = access
        self.allows = allows
    }

    var front = "Notes"
    private(set) var frontAppName: String?

    func noteFrontApp() { frontAppName = front }

    func access(_ permission: ScreenPermission) -> ScreenAccess { current }

    func requestAccess(_ permission: ScreenPermission) async -> Bool {
        requests.append(permission)
        if allows { current = .granted }
        return allows
    }

    func openPrivacySettings(_ permission: ScreenPermission) {}

    func grab(_ grab: ScreenGrab) async throws -> ScreenClip? {
        if cancels { return nil }
        return grab == .selectedText
            ? ScreenClip(.text(text), source: "Notes") : ScreenClip(.picture(Data([0])), source: "Notes")
    }
}
