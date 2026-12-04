import Foundation
import HermesKit
import SwiftUI

/// Images already read and decoded, by where they came from and how big they were decoded, so a
/// chat opened again draws its images at once and at their size. Each one used to start over
/// with a spinner, read and decode again, and lay the chat out a second time when it arrived:
/// about 40 ms of opening a chat with images. Capped by memory; the system lets go of entries
/// when it's short.
@MainActor final class DecodedImages {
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

    init(limit: Int = 200 << 20) {
        cache.totalCostLimit = limit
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
        cache.setObject(entry, forKey: key as NSString, cost: cost)
    }
}
