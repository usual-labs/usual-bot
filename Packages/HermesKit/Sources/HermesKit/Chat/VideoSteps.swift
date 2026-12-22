import CoreGraphics
import Foundation

/// How small a video is made before it's sent. A phone's video as shot is far over any upload
/// limit (about 60 MB a minute at 1080p, several times that at 4K), so it's re-encoded on the
/// device as H.264 `.mp4` at a fixed rate, which makes its size follow from its length.
public struct VideoStep: Equatable, Sendable, CustomStringConvertible {
    /// The frame's longer and shorter side at most; a smaller video keeps its own size.
    public let longSide: Int
    public let shortSide: Int
    public let videoBitsPerSecond: Int
    public let audioBitsPerSecond: Int

    /// 1280×720 at 2.5 Mbit/s with 128 kbit/s sound: about 2 minutes 25 seconds in a chat's
    /// 50 MB, 40 seconds in a room's 15 MB.
    public static let hd = VideoStep(
        longSide: 1280, shortSide: 720, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000)
    /// 960×540 at 1.2 Mbit/s with 96 kbit/s sound: about 4½ minutes in a chat's 50 MB,
    /// which the box rounds down to "About 4 minutes", and 80 seconds in a room's 15 MB ("About 1
    /// minute").
    public static let sd = VideoStep(
        longSide: 960, shortSide: 540, videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 96_000)
    /// Tried in order.
    public static let all = [hd, sd]

    public var description: String { "\(longSide)x\(shortSide)" }

    /// Room for the encoder running over its rate and for the file's own structure.
    static let headroom = 1.1

    /// About what `seconds` of video comes to at this step.
    public func expectedBytes(seconds: Double) -> Int {
        Int((seconds * Double(videoBitsPerSecond + audioBitsPerSecond) / 8 * Self.headroom).rounded(.up))
    }

    /// The longest video that fits in `budget` bytes at this step.
    public func longestSeconds(fitting budget: Int) -> Double {
        Double(budget) / (Double(videoBitsPerSecond + audioBitsPerSecond) / 8 * Self.headroom)
    }

    /// The frame size for a video of `natural` size: the same shape, no larger than this step
    /// and never larger than the video, in even numbers as the encoder wants.
    public func frameSize(for natural: CGSize) -> CGSize {
        let long = max(abs(natural.width), abs(natural.height))
        let short = min(abs(natural.width), abs(natural.height))
        guard long > 0, short > 0 else { return CGSize(width: shortSide, height: shortSide) }
        let scale = min(1, Double(longSide) / long, Double(shortSide) / short)
        func even(_ value: Double) -> Double { max(2, (value * scale / 2).rounded() * 2) }
        return CGSize(width: even(abs(natural.width)), height: even(abs(natural.height)))
    }
}

/// Which step a video goes at: the first that it fits in, so a short clip keeps the better picture.
public enum VideoPlan {
    /// The step for `seconds` of video in `budget` bytes, after `tried` steps that came out too
    /// large; `nil` when no step is small enough.
    public static func step(seconds: Double, budget: Int, after tried: VideoStep? = nil) -> VideoStep? {
        var steps = VideoStep.all
        if let tried, let index = steps.firstIndex(of: tried) { steps = Array(steps[(index + 1)...]) }
        return steps.first { $0.expectedBytes(seconds: seconds) <= budget }
    }

    /// The longest video that can go in `budget` bytes at all.
    public static func longestSeconds(budget: Int) -> Double {
        VideoStep.all.last?.longestSeconds(fitting: budget) ?? 0
    }

    /// What the box says about a video too long to send, with how much fits.
    public static func tooLong(budget: Int, withOthers: Bool = false) -> String {
        let fits = fits(seconds: longestSeconds(budget: budget))
        if withOthers { return String(localized: "That video is too long to send with what's attached. \(fits)") }
        return String(localized: "That video is too long to send. \(fits)")
    }

    /// "About 4 minutes fits." in whole minutes, rounded down,, or tens of seconds under a minute.
    static func fits(seconds: Double) -> String {
        let minutes = Int(seconds / 60)
        if minutes >= 2 { return String(localized: "About \(minutes) minutes fits.") }
        if minutes == 1 { return String(localized: "About 1 minute fits.") }
        return String(localized: "About \(max(10, Int(seconds / 10) * 10)) seconds fits.")
    }
}
