import ExpoModulesCore

struct BotRecord: Record {
  @Field var gateway: String = ""
  @Field var gatewayName: String = ""
  @Field var id: String = ""
  @Field var name: String = ""
}

/// What `index.ts` calls.
public final class ShareBoxModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShareBox")

    AsyncFunction("keepBots") { (bots: [BotRecord]) -> Bool in
      let changed = SharedBots.write(bots.map { SharedBot(gateway: $0.gateway, gatewayName: $0.gatewayName, id: $0.id, name: $0.name) })
      if changed, let names = NSClassFromString("TrialShortcutNames") as? NSObject.Type {
        DispatchQueue.main.async { _ = names.perform(NSSelectorFromString("refresh")) }
      }
      return changed
    }

    // Everything shared since the last time, its files now the app's own.
    AsyncFunction("take") { () throws -> [[String: Any]] in
      try SharedItems.all().map { item in
        let folder = URL.cachesDirectory.appending(path: "shared/\(item.id)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var files: [[String: Any]] = []
        for (index, file) in item.files.enumerated() {
          guard let data = SharedItems.file(index, of: item) else { continue }
          let place = folder.appending(path: "\(index)-\(file.name.replacingOccurrences(of: "/", with: "-"))")
          try data.write(to: place)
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
