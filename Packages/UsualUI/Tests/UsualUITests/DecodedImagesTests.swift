import HermesKit
import SwiftUI
import Testing

@testable import UsualUI

@MainActor struct DecodedImagesTests {
    @Test func aPathIsKeptApartForEachProfileAndSize() {
        let path = MediaSource.gateway("/home/hermes/chart.png")
        let keys: Set = [
            DecodedImages.key(path, profile: "forge", maxPixels: 1400),
            DecodedImages.key(path, profile: "atlas", maxPixels: 1400),
            DecodedImages.key(path, profile: "forge", maxPixels: 400),
        ]
        #expect(keys.count == 3)
    }

    @Test func aKeptImageComesBackUntilTheLimitPushesItOut() {
        let images = DecodedImages(limit: 1000)
        let entry = DecodedImages.Entry(
            data: Data(count: 10), image: Image(systemName: "photo"), pixels: CGSize(width: 10, height: 10))
        images.keep(entry, as: "a")
        #expect(images.entry("a") === entry)
        let big = DecodedImages.Entry(
            data: Data(count: 10), image: Image(systemName: "photo"), pixels: CGSize(width: 15, height: 15))
        images.keep(big, as: "b")
        // 410 and 910 together pass the 1,000 limit: one of them goes.
        #expect(images.entry("a") == nil || images.entry("b") == nil)
    }
}
