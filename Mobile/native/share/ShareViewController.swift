import Intents
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The share sheet's own screen: choose a Bot, add words, send. React Native doesn't fit in the memory
/// iOS gives this, so it's Swift, and hands what you shared to the app, which opens and sends it.
final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
    let host = UIHostingController(
      rootView: ShareScreen(
        bots: SharedBots.read(), asked: (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier, load: { await Shared.load(providers) }, openApp: { [weak self] in await self?.openApp() ?? false },
        done: { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) },
        cancel: { [weak self] in self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled)) }))
    addChild(host)
    host.view.frame = view.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(host.view)
    host.didMove(toParent: self)
  }

  /// As the SwiftUI app's own share sheet does it: iOS gives no supported way, but the app's
  /// `UIApplication` is in the responder chain.
  private func openApp() async -> Bool {
    var responder: UIResponder? = self
    while let current = responder, !(current is UIApplication) { responder = current.next }
    let selector = NSSelectorFromString("openURL:options:completionHandler:")
    guard let application = responder, let method = class_getInstanceMethod(type(of: application), selector) else { return false }
    typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, (@convention(block) (Bool) -> Void)?) -> Void
    let open = unsafeBitCast(method_getImplementation(method), to: Open.self)
    return await withCheckedContinuation { continuation in
      open(application, selector, NSURL(string: "labs.usual.UsualBot://share")!, NSDictionary()) { continuation.resume(returning: $0) }
    }
  }
}

/// What came in: words and links as text, the rest as files, copied and never read whole: iOS gives this
/// little memory.
private struct Shared {
  var text = ""
  var files: [(name: String, url: URL)] = []
  var problems: [String] = []

  /// Hermes takes no more in one message.
  private static let limit = 50 * 1024 * 1024

  static func load(_ providers: [NSItemProvider]) async -> Shared {
    var shared = Shared()
    var words: [String] = []
    var refused = 0
    for provider in providers {
      let types = provider.registeredContentTypes
      let isFile = types.contains { $0.conforms(to: .fileURL) }
      // A text file from Files offers its text too, and should come as the file.
      let type = types.first { !$0.conforms(to: .url) && ($0.conforms(to: .data) || $0.conforms(to: .package)) && (isFile || !$0.conforms(to: .text)) }
      if let type = type ?? (isFile ? .data : nil) {
        switch await copy(provider, type) {
        case .copied(let name, let url): shared.files.append((name, url))
        case .tooLarge(let name, let bytes):
          shared.problems.append("\(name) is \(max(51, bytes / 1024 / 1024)) MB, so it’s left out. Files can be up to 50 MB.")
        case nil: refused += 1
        }
      } else if let link = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
        words.append(link.absoluteString)
      } else if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
        words.append(text)
      } else {
        refused += 1
      }
    }
    shared.text = words.joined(separator: "\n\n")
    if refused > 0 {
      shared.problems.append(providers.count == 1 ? "Usual Bot can’t take this kind of item." : "Usual Bot can’t take \(refused) of these, so they’re left out.")
    }
    return shared
  }

  private enum Copy {
    case copied(String, URL)
    case tooLarge(String, Int)
  }

  private static func copy(_ provider: NSItemProvider, _ type: UTType) async -> Copy? {
    let suggested = provider.suggestedName
    return await withCheckedContinuation { continuation in
      _ = provider.loadFileRepresentation(for: type) { url, _, _ in
        // The file is gone once this returns, so it's copied here.
        continuation.resume(returning: url.flatMap { copied($0, suggested, type) })
      }
    }
  }

  private static func copied(_ url: URL, _ suggested: String?, _ type: UTType) -> Copy? {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let ending = url.pathExtension.isEmpty ? type.preferredFilenameExtension ?? "" : url.pathExtension
    // Photos names its copies by an ID; the suggested name is the one you know.
    let base = suggested.map { ($0 as NSString).pathExtension.lowercased() == ending.lowercased() ? ($0 as NSString).deletingPathExtension : $0 }
      ?? url.deletingPathExtension().lastPathComponent
    let place = URL.temporaryDirectory.appending(path: UUID().uuidString)
    if type.conforms(to: .image), type != .gif, smaller(url, to: place) { return .copied("\(base).jpg", place) }
    let name = ending.isEmpty ? base : "\(base).\(ending)"
    if let bytes = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, bytes > limit { return .tooLarge(name, bytes) }
    return (try? FileManager.default.copyItem(at: url, to: place)) == nil ? nil : .copied(name, place)
  }

  /// At most 2,560 points across, as JPEG: read at that size, never whole.
  private static func smaller(_ file: URL, to place: URL) -> Bool {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2560,
    ]
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.85)
    else { return false }
    return (try? jpeg.write(to: place)) != nil
  }
}

private struct ShareScreen: View {
  let bots: [SharedBot]
  /// The chat you chose in the share sheet's top row, as `<gateway>/<chat>` (`suggestions.ts`).
  let asked: String?
  let load: () async -> Shared
  let openApp: () async -> Bool
  let done: () -> Void
  let cancel: () -> Void
  @State private var shared: Shared?
  @State private var text = ""
  @State private var chosen: SharedBot?
  @State private var problem: String?
  private let opened = Date().timeIntervalSince1970 * 1000

  var body: some View {
    NavigationStack {
      Form {
        ForEach([problem].compactMap { $0 } + (shared?.problems ?? []), id: \.self) { words in Section { Text(words).foregroundStyle(.red) } }
        Section { TextField("Message", text: $text, axis: .vertical).lineLimit(2...8) }
        if let files = shared?.files, !files.isEmpty {
          Section { ForEach(files.indices, id: \.self) { Label(files[$0].name, systemImage: "paperclip").lineLimit(1) } }
        }
        Section("To") {
          if bots.isEmpty { Text("Open Usual Bot once so it can list your Bots here.") }
          ForEach(bots, id: \.self) { bot in
            Button { chosen = bot } label: {
              HStack {
                Text(bot.name)
                Spacer()
                if chosen == bot { Image(systemName: "checkmark").foregroundStyle(.tint) }
              }
            }
            .foregroundStyle(.primary)
            .accessibilityAddTraits(chosen == bot ? .isSelected : [])
          }
        }
      }
      .navigationTitle("Usual Bot")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: cancel) }
        ToolbarItem(placement: .confirmationAction) {
          Button("Send", action: send).disabled(chosen == nil || shared == nil || (text.isEmpty && shared?.files.isEmpty != false))
        }
      }
    }
    .task {
      chosen = bots.first { "\($0.gateway)/\($0.id)" == asked }
      let found = await load()
      shared = found
      text = found.text
    }
  }

  private func send() {
    guard let chosen, let shared else { return }
    let item = SharedItem(
      id: UUID().uuidString, gateway: chosen.gateway, chat: chosen.id, name: chosen.name, text: text,
      files: shared.files.map { .init(name: $0.name) }, opened: opened, sent: Date().timeIntervalSince1970 * 1000,
      memoryMB: Self.memoryMB)
    do {
      try SharedItems.put(item, files: shared.files.map(\.url))
    } catch {
      problem = "Couldn’t hand this to Usual Bot. \(error.localizedDescription)"
      return
    }
    Task {
      if await openApp() { done() } else { problem = "It’s waiting. Open Usual Bot to send it." }
    }
  }

  private static var memoryMB: Int {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let status = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return status == KERN_SUCCESS ? Int(info.phys_footprint / 1_048_576) : 0
  }
}
