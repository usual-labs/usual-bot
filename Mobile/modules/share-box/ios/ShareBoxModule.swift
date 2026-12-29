import ExpoModulesCore
import UIKit
import WidgetKit

struct GlanceChatRecord: Record {
  @Field var id: String = ""
  @Field var name: String = ""
  @Field var tint: String = ""
  @Field var isRoom: Bool = false
  @Field var status: String = ""
  @Field var count: Int = 0

  var chat: Glance.Chat { Glance.Chat(id: id, name: name, tint: tint, isRoom: isRoom, status: status, count: count) }
}

struct GlanceRecord: Record {
  @Field var isSignedIn: Bool = false
  @Field var isOnline: Bool = false
  @Field var waiting: [GlanceChatRecord] = []
  @Field var working: [GlanceChatRecord] = []
}

struct BotRecord: Record {
  @Field var gateway: String = ""
  @Field var gatewayName: String = ""
  @Field var id: String = ""
  @Field var name: String = ""
  @Field var isRoom: Bool = false
}

/// What `index.ts` calls.
public final class ShareBoxModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareBox")

    AsyncFunction("keepBots") { (bots: [BotRecord]) -> Bool in
      let changed = SharedBots.write(bots.map { SharedBot(gateway: $0.gateway, gatewayName: $0.gatewayName, id: $0.id, name: $0.name, isRoom: $0.isRoom) })
      if changed, let names = NSClassFromString("UsualBotShortcutNames") as? NSObject.Type {
        DispatchQueue.main.async { _ = names.perform(NSSelectorFromString("refresh")) }
      }
      return changed
    }

    // Who waits and who works, for the widgets, which are drawn again only when that changed. `pictures`
    // are files by Bot, of every Bot `gateway` has: for light and for dark. Notifications show them too, `dark` or not.
    AsyncFunction("keepGlance") { (glance: GlanceRecord, pictures: [String: [URL]], gateway: String, dark: Bool) -> Bool in
      guard let store = GlanceStore.appGroup() else { return false }
      let new = Glance(
        isSignedIn: glance.isSignedIn, isOnline: glance.isOnline, waiting: glance.waiting.map(\.chat), working: glance.working.map(\.chat))
      var changed = !new.sameContent(as: store.read()) && store.write(new)
      store.keepPictures(of: Set(pictures.keys))
      store.describePictures(gateway: gateway, dark: dark)
      for (id, files) in pictures {
        for (file, isDark) in zip(files, [false, true]) {
          guard let picture = UIImage(contentsOfFile: file.path)?.preparingThumbnail(of: CGSize(width: 78, height: 78))?.pngData() else { continue }
          if store.writePicture(picture, for: id, dark: isDark) { changed = true }
        }
      }
      if changed { WidgetCenter.shared.reloadAllTimelines() }
      return changed
    }

    // Everything shared since the last time, its files now the app's own.
    AsyncFunction("take") { () throws -> [[String: Any]] in
      try SharedItems.all().map { item in
        let folder = URL.cachesDirectory.appending(path: "shared/\(item.id)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var files: [[String: Any]] = []
        for (index, file) in item.files.enumerated() {
          let place = folder.appending(path: "\(index)-\(file.name.replacingOccurrences(of: "/", with: "-"))")
          guard (try? SharedItems.move(index, of: item, to: place)) != nil else { continue }
          files.append(["name": file.name, "uri": place.absoluteString])
        }
        SharedItems.drop(item)
        return [
          "id": item.id, "gateway": item.gateway, "chat": item.chat, "name": item.name, "text": item.text, "files": files,
          "lost": item.files.count - files.count, "opened": item.opened, "sent": item.sent, "memoryMB": item.memoryMB,
        ]
      }
    }
  }
}
