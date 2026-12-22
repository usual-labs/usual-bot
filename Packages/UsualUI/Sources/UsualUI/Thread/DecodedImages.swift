import Foundation
import HermesKit
import SwiftUI
import os

/// Images already read and decoded, by where they came from and how big they were decoded, so a
/// chat opened again draws its images at once and at their size. Each one used to start over
/// with a spinner, read and decode again, and lay the chat out a second time when it arrived:
/// about 40 ms of opening a chat with images. Capped by memory; the system lets go of entries
/// when it's short.
@MainActor final class DecodedImages: NSObject, NSCacheDelegate {
    static let shared = DecodedImages()

    final class Entry {
        let data: Data
        let image: Image
        let pixels: CGSize

        init(data: Data, image: Image, pixels: CGSize) {
            self.data = data
            self.image = image
            self.pixels = pixels
        }
    }

    private let cache = NSCache<NSString, Entry>()
    /// What each entry kept costs, by entry, and what's kept under each key: the cache lets go of
    /// entries on its own and doesn't say how much it holds. For diagnostics.
    private struct Held {
        var entries: [ObjectIdentifier: (key: String, cost: Int)] = [:]
        var keys: [String: ObjectIdentifier] = [:]
        var bytes = 0

        mutating func remove(_ id: ObjectIdentifier) {
            guard let entry = entries.removeValue(forKey: id) else { return }
            bytes -= entry.cost
            if keys[entry.key] == id { keys[entry.key] = nil }
        }
    }

    private nonisolated let held = OSAllocatedUnfairLock(initialState: Held())

    init(limit: Int = 200 << 20) {
        super.init()
        cache.totalCostLimit = limit
        cache.delegate = self
    }

    /// The bytes held, as `keep` counted them.
    var bytes: Int { held.withLock { $0.bytes } }

    nonisolated func cache(_ cache: NSCache<AnyObject, AnyObject>, willEvictObject object: Any) {
        let id = ObjectIdentifier(object as AnyObject)
        held.withLock { $0.remove(id) }
    }

    /// `profile`: whose files a gateway path is read as; the same path can be two profiles' files.
    static func key(_ source: MediaSource, profile: String?, maxPixels: Int) -> String {
        switch source {
        case .gateway(let path): "gateway \(profile ?? "") \(maxPixels) \(path)"
        case .web(let url): "web \(maxPixels) \(url.absoluteString)"
        }
    }

    func entry(_ key: String) -> Entry? { cache.object(forKey: key as NSString) }

    func keep(_ entry: Entry, as key: String) {
        // Decoded pixels at four bytes each, and the file itself, kept for opening it.
        let cost = Int(entry.pixels.width * entry.pixels.height) * 4 + entry.data.count
        let id = ObjectIdentifier(entry)
        held.withLock { held in
            // One kept under this key before goes now, whether or not the cache says so.
            if let old = held.keys[key] { held.remove(old) }
            held.keys[key] = id
            held.entries[id] = (key, cost)
            held.bytes += cost
        }
        cache.setObject(entry, forKey: key as NSString, cost: cost)
    }
}
