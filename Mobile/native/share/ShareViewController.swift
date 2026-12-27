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
      open(application, selector, NSURL(string: "usualbottrial://share")!, NSDictionary()) { continuation.resume(returning: $0) }
    }
  }
}

/// What came in: words and links as text, the rest as files.
private struct Shared {
  var text = ""
  var files: [(name: String, data: Data)] = []
  var problem: String?

  /// More than this doesn't go through a Keychain, which is all the trial has.
  static let limit = 12 * 1024 * 1024

  static func load(_ providers: [NSItemProvider]) async -> Shared {
    var shared = Shared()
    var words: [String] = []
    for provider in providers {
      if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
        if let data = await data(provider, .image), let picture = smaller(data) { shared.files.append((name(provider, "Photo", "jpg"), picture)) }
      } else if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) || provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) || provider.hasItemConformingToTypeIdentifier(UTType.pdf.identifier) {
        let kind = provider.registeredTypeIdentifiers.compactMap { UTType($0) }.first { $0 != .fileURL && $0.conforms(to: .data) } ?? .data
        if let data = await data(provider, kind) { shared.files.append((name(provider, "File", kind.preferredFilenameExtension ?? ""), data)) }
      } else if let link = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
        words.append(link.absoluteString)
      } else if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
        words.append(text)
      }
    }
    shared.text = words.joined(separator: "\n\n")
    if shared.files.reduce(0, { $0 + $1.data.count }) > limit {
      shared.files = []
      shared.problem = "That’s over 12 MB, which the trial’s share sheet can’t pass on. Open the trial and add it in the chat."
    }
    return shared
  }

  private static func data(_ provider: NSItemProvider, _ type: UTType) async -> Data? {
    await withCheckedContinuation { continuation in
      _ = provider.loadDataRepresentation(for: type) { data, _ in continuation.resume(returning: data) }
    }
  }

  /// At most 2,560 points across, as JPEG: read at that size, never whole.
  private static func smaller(_ data: Data) -> Data? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2560,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { return nil }
    return UIImage(cgImage: image).jpegData(compressionQuality: 0.85)
  }

  private static func name(_ provider: NSItemProvider, _ otherwise: String, _ ending: String) -> String {
    let base = provider.suggestedName.map { ($0 as NSString).deletingPathExtension } ?? otherwise
    return ending.isEmpty ? base : "\(base).\(ending)"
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
        if let words = problem ?? shared?.problem { Section { Text(words).foregroundStyle(.red) } }
        Section { TextField("Message", text: $text, axis: .vertical).lineLimit(2...8) }
        if let files = shared?.files, !files.isEmpty {
          Section { ForEach(files.indices, id: \.self) { Label(files[$0].name, systemImage: "paperclip").lineLimit(1) } }
        }
        Section("To") {
          if bots.isEmpty { Text("Open Usual Bot Trial once so it can list your Bots here.") }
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
      .navigationTitle("Usual Bot Trial")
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
      files: shared.files.map { .init(name: $0.name, bytes: $0.data.count) }, opened: opened, sent: Date().timeIntervalSince1970 * 1000,
      memoryMB: Self.memoryMB)
    guard SharedItems.put(item, files: shared.files.map(\.data)) else {
      problem = "It couldn’t be handed to the app. Try something smaller."
      return
    }
    Task {
      if await openApp() { done() } else { problem = "It’s waiting. Open Usual Bot Trial to send it." }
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
