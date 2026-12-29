import AVFoundation
import UIKit

/// What a sound or a video is before it plays, as in the SwiftUI app (`PlayableMedia.swift`):
/// nothing when this iPhone can't play it.
enum Playable {
  static func sound(_ url: URL, bars: Int) async -> [String: Any]? {
    guard let seconds = await length(of: AVURLAsset(url: url)) else { return nil }
    let levels = await Task.detached(priority: .utility) { loudness(of: url, bars: bars) }.value
    return ["seconds": seconds, "levels": levels]
  }

  /// `picture`: its first moments, beside it in the app's cache.
  static func video(_ url: URL) async -> [String: Any]? {
    let asset = AVURLAsset(url: url)
    guard let seconds = await length(of: asset) else { return nil }
    let maker = AVAssetImageGenerator(asset: asset)
    maker.appliesPreferredTrackTransform = true
    maker.maximumSize = CGSize(width: 840, height: 720)
    var video: [String: Any] = ["seconds": seconds, "width": 16.0, "height": 9.0]
    guard let frame = try? await maker.image(at: CMTime(seconds: min(0.5, seconds / 2), preferredTimescale: 600)).image else { return video }
    video["width"] = Double(frame.width)
    video["height"] = Double(frame.height)
    let file = url.appendingPathExtension("frame.jpg")
    if (try? UIImage(cgImage: frame).jpegData(compressionQuality: 0.85)?.write(to: file, options: .atomic)) != nil {
      video["picture"] = file.absoluteString
    }
    return video
  }

  private static func length(of asset: AVURLAsset) async -> Double? {
    guard (try? await asset.load(.isPlayable)) == true, let time = try? await asset.load(.duration), time.isNumeric, time.seconds > 0 else { return nil }
    return time.seconds
  }

  /// The loudest sample in each of `bars` stretches, the loudest of all being 1. None for a kind that can't be read that way.
  private static func loudness(of url: URL, bars: Int) -> [Double] {
    guard let file = try? AVAudioFile(forReading: url), file.length > 0 else { return [] }
    let stretch = AVAudioFrameCount(max(1, file.length / AVAudioFramePosition(max(1, bars))))
    guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: stretch) else { return [] }
    var levels: [Double] = []
    while levels.count < bars, (try? file.read(into: buffer, frameCount: stretch)) != nil, buffer.frameLength > 0 {
      guard let samples = buffer.floatChannelData?[0] else { return [] }
      var loudest: Float = 0
      for index in 0..<Int(buffer.frameLength) { loudest = max(loudest, abs(samples[index])) }
      levels.append(Double(loudest))
    }
    let top = levels.max() ?? 0
    return top > 0 ? levels.map { $0 / top } : []
  }
}
