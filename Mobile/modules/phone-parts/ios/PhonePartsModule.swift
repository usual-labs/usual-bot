import AVFoundation
import EventKit
import EventKitUI
import ExpoModulesCore
import Intents
import UserNotifications

struct EventRecord: Record {
  @Field var title: String = ""
  /// Milliseconds since 1970.
  @Field var start: Double = 0
  @Field var end: Double = 0
  @Field var isAllDay: Bool = false
  @Field var timeZone: String?
}

struct QuickActionRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var detail: String?
  @Field var symbol: String = ""
  @Field var link: String = ""
}

struct MessagedRecord: Record {
  @Field var conversation: String = ""
  @Field var name: String = ""
  @Field var isRoom: Bool = false
  @Field var picture: URL?
}

/// One round picture among those drawn together. Lengths are parts of the whole's side.
struct FaceRecord: Record {
  /// A file, or a `data:` address.
  @Field var picture: String = ""
  /// `#RRGGBB`, behind it.
  @Field var ground: String = "#FFFFFF"
  @Field var side: Double = 1
  @Field var left: Double = 0
  @Field var top: Double = 0
  /// How much of its circle the picture fills, and how far from the middle, as parts of the circle.
  @Field var zoom: Double = 1
  @Field var right: Double = 0
  @Field var down: Double = 0
  /// Cut out of what's under it, this wide.
  @Field var gap: Double = 0
}

struct PhonePartsFailure: Error, LocalizedError {
  let words: String
  var errorDescription: String? { words }
}

/// What `index.ts` calls: things iOS has that React Native doesn't, each a few lines.
public final class PhonePartsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PhoneParts")
    Events("onCode", "onQuickAction", "onVideo", "onPutBack")

    OnCreate { [weak self] in
      Backups.leaveOut()
      let quick = { () -> Void in self?.sendEvent("onQuickAction") }
      let code = { (text: String) -> Void in self?.sendEvent("onCode", ["text": text]) }
      let video = { (id: String, share: Double) -> Void in self?.sendEvent("onVideo", ["id": id, "share": share]) }
      let putBack = { (points: CGFloat) -> Void in self?.sendEvent("onPutBack", ["points": points]) }
      try? FileManager.default.removeItem(at: Videos.folder)
      DispatchQueue.main.async {
        Videos.tell = video
        QuickActions.tell = quick
        CodeScan.shared.found = code
        PagePlaces.shared.tell = putBack
        PagePlaces.shared.watch()
      }
    }

    // MARK: The camera

    AsyncFunction("canScanDocuments") { () -> Bool in MainActor.assumeIsolated { DocumentScan.isSupported } }.runOnQueue(.main)
    AsyncFunction("canScanCodes") { () -> Bool in MainActor.assumeIsolated { CodeScan.isSupported } }.runOnQueue(.main)

    // The pages as one PDF, and the words on them beside it. Nothing when you cancel.
    AsyncFunction("scanDocument") { () async throws -> [[String: Any]] in try await DocumentScan.shared.run() }

    // Shows the camera until `closeScanner`, or you do; each code it sees comes as `onCode`.
    AsyncFunction("scanCode") { (hint: String) async throws in try await CodeScan.shared.run(hint: hint) }
    AsyncFunction("scannerSays") { (words: String) in MainActor.assumeIsolated { CodeScan.shared.say(words) } }.runOnQueue(.main)
    AsyncFunction("closeScanner") { MainActor.assumeIsolated { CodeScan.shared.close() } }.runOnQueue(.main)

    // MARK: Pictures and sound

    AsyncFunction("savePicture") { (file: URL) async throws in try await PictureSaver.save(file) }

    AsyncFunction("copyPicture") { (file: URL) throws in
      guard let picture = UIImage(data: try Data(contentsOf: file)) else { throw PhonePartsFailure(words: "This picture can’t be copied.") }
      UIPasteboard.general.image = picture
    }.runOnQueue(.main)

    // A Bot's or a room's picture as the app shows it, as a file: iOS takes one for a notification, a widget and the share sheet.
    AsyncFunction("drawFaces") { (faces: [FaceRecord], side: Double, name: String) throws -> String in
      try Faces.draw(faces, side: side, name: name).absoluteString
    }

    // MARK: Photos and videos to send

    AsyncFunction("pickMedia") { (limit: Int) async throws -> [[String: Any]] in try await PhotoPick.shared.run(limit: limit) }
    AsyncFunction("takePicked") { (id: String) async throws -> [String: Any] in try await PhotoPick.shared.take(id) }
    AsyncFunction("forgetPicked") { (id: String) in MainActor.assumeIsolated { PhotoPick.shared.forget(id) } }.runOnQueue(.main)
    // How far along it is comes as `onVideo`.
    AsyncFunction("exportVideo") { (id: String, source: URL, step: VideoStepRecord) async throws -> [String: Any] in
      try await Videos.export(id, source: source, step: step)
    }
    AsyncFunction("stopVideo") { (id: String) in MainActor.assumeIsolated { Videos.stop(id) } }.runOnQueue(.main)

    // MARK: Words

    Function("measureCells") { (cells: [[RunRecord]], size: Double) -> [[Double]] in Letters.measure(cells, size: size) }
    AsyncFunction("drawSymbol") { (name: String, side: Double, isBold: Bool) throws -> String in
      try Letters.symbol(name, side: side, isBold: isBold).absoluteString
    }
    // In each form a pasting app may take: a table in Notes, cells in Numbers, Markdown elsewhere.
    AsyncFunction("copyTable") { (html: String, tabs: String, markdown: String) in
      UIPasteboard.general.items = [["public.html": html, "public.utf8-tab-separated-values-text": tabs, "public.utf8-plain-text": markdown]]
    }.runOnQueue(.main)

    // A recording's length and how loud each part is, from 0 to 1.
    AsyncFunction("soundOf") { (file: URL, bars: Int) async -> [String: Any]? in await Playable.sound(file, bars: bars) }
    AsyncFunction("videoOf") { (file: URL) async -> [String: Any]? in await Playable.video(file) }

    // MARK: The rest of the phone

    // Calendar's own new-event sheet, which needs no permission: nothing is saved without you.
    AsyncFunction("addEvent") { (event: EventRecord) in MainActor.assumeIsolated { NewEvent.shared.show(event) } }.runOnQueue(.main)

    AsyncFunction("setQuickActions") { (actions: [QuickActionRecord]) in
      MainActor.assumeIsolated { QuickActions.set(actions) }
    }.runOnQueue(.main)
    AsyncFunction("takeQuickAction") { () -> String? in
      MainActor.assumeIsolated { QuickActions.take() }
    }.runOnQueue(.main)

    AsyncFunction("setBadge") { (count: Int) async throws in try await UNUserNotificationCenter.current().setBadgeCount(count) }

    // For the share sheet's top row, which shows who you message.
    AsyncFunction("messaged") { (chat: MessagedRecord) in ShareSuggestions.donate(chat) }
    AsyncFunction("forgetMessaged") { (group: String) in INInteraction.delete(with: group) { _ in } }
  }
}

/// What's on screen now, to show something over it.
@MainActor func topController() -> UIViewController? {
  let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
  var top = (windows.first(where: \.isKeyWindow) ?? windows.first { !$0.isHidden && $0.windowLevel == .normal })?.rootViewController
  while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
  return top
}

/// Shows it once whatever is closing has gone: over a menu still on its way out, it would close with it.
@MainActor func present(_ controller: UIViewController) async throws {
  for _ in 0..<40 {
    if let top = topController(), !top.isBeingPresented, !(top is UIAlertController), top.transitionCoordinator == nil {
      return top.present(controller, animated: true)
    }
    try await Task.sleep(for: .milliseconds(50))
  }
  throw PhonePartsFailure(words: "The screen was busy. Try again.")
}

@MainActor private final class NewEvent: NSObject, @preconcurrency EKEventEditViewDelegate {
  static let shared = NewEvent()
  private let store = EKEventStore()

  func show(_ record: EventRecord) {
    let event = EKEvent(eventStore: store)
    event.title = record.title
    event.startDate = Date(timeIntervalSince1970: record.start / 1000)
    event.endDate = Date(timeIntervalSince1970: record.end / 1000)
    event.isAllDay = record.isAllDay
    event.timeZone = record.timeZone.flatMap(TimeZone.init(identifier:))
    let editor = EKEventEditViewController()
    editor.eventStore = store
    editor.event = event
    editor.editViewDelegate = self
    Task { try? await present(editor) }
  }

  func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
    controller.dismiss(animated: true)
  }
}

private final class PictureSaver: NSObject {
  private let done: CheckedContinuation<Void, any Error>
  private init(_ done: CheckedContinuation<Void, any Error>) { self.done = done }

  @MainActor static func save(_ file: URL) async throws {
    guard let picture = UIImage(data: try Data(contentsOf: file)) else { throw PhonePartsFailure(words: "This picture can’t be saved.") }
    try await withCheckedThrowingContinuation { continuation in
      // Kept by the call itself until it answers.
      let saver = Unmanaged.passRetained(PictureSaver(continuation))
      UIImageWriteToSavedPhotosAlbum(picture, saver.takeUnretainedValue(), #selector(saved), saver.toOpaque())
    }
  }

  @objc private func saved(_ picture: UIImage, error: (any Error)?, context: UnsafeMutableRawPointer) {
    Unmanaged<PictureSaver>.fromOpaque(context).release()
    if error != nil {
      done.resume(throwing: PhonePartsFailure(words: "It wasn’t saved. Allow Usual Bot to add to Photos in Settings, then try again."))
    } else {
      done.resume()
    }
  }
}

/// The Bots you message, in iOS's own share sheet: the chat's name, its picture and an ID, never what you wrote.
private enum ShareSuggestions {
  static func donate(_ chat: MessagedRecord) {
    let image = chat.picture.flatMap { try? Data(contentsOf: $0) }.map { INImage(imageData: $0) }
    let recipient = INPerson(
      personHandle: INPersonHandle(value: chat.conversation, type: .unknown), nameComponents: nil, displayName: chat.name, image: image,
      contactIdentifier: nil, customIdentifier: chat.conversation)
    let intent = INSendMessageIntent(
      recipients: [recipient], outgoingMessageType: .outgoingMessageText, content: nil,
      speakableGroupName: chat.isRoom ? INSpeakableString(spokenPhrase: chat.name) : nil, conversationIdentifier: chat.conversation,
      serviceName: nil, sender: nil, attachments: nil)
    if chat.isRoom, let image { intent.setImage(image, forParameterNamed: \.speakableGroupName) }
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .outgoing
    // By gateway, so signing out of one takes its suggestions away.
    interaction.groupIdentifier = String(chat.conversation.prefix { $0 != "/" })
    interaction.donate { _ in }
  }
}

/// What touching and holding the app's icon offers. Each is a link, so it does what that link does.
@MainActor enum QuickActions {
  static var tell: (() -> Void)?
  private static var tapped: String?

  static func set(_ actions: [QuickActionRecord]) {
    UIApplication.shared.shortcutItems = actions.map {
      UIApplicationShortcutItem(
        type: $0.id, localizedTitle: $0.title, localizedSubtitle: $0.detail, icon: UIApplicationShortcutIcon(systemImageName: $0.symbol),
        userInfo: ["link": $0.link as NSString])
    }
  }

  static func perform(_ item: UIApplicationShortcutItem) -> Bool {
    guard let link = item.userInfo?["link"] as? String else { return false }
    tapped = link
    tell?()
    return true
  }

  static func take() -> String? {
    defer { tapped = nil }
    return tapped
  }
}

public final class QuickActionsSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void
  ) {
    completionHandler(MainActor.assumeIsolated { QuickActions.perform(shortcutItem) })
  }
}
