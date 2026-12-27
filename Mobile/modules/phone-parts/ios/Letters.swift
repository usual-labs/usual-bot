import ExpoModulesCore

/// A stretch of one cell's words in one look.
struct RunRecord: Record {
  @Field var text: String = ""
  @Field var isBold: Bool = false
  @Field var isCode: Bool = false
  /// Room beside it for a link's picture, as part of the letters' size.
  @Field var lead: Double = 0
}

/// How wide words are as React Native draws them, which it only says once they're on screen: a
/// table's columns are worked out before.
enum Letters {
  /// For each cell its widest line and its longest word.
  static func measure(_ cells: [[RunRecord]], size: Double) -> [[Double]] {
    cells.map { runs in
      var widest = 0.0, line = 0.0, longest = 0.0, word = 0.0
      for run in runs {
        let font: UIFont = run.isCode ? .monospacedSystemFont(ofSize: size * 0.9, weight: .regular) : .systemFont(ofSize: size, weight: run.isBold ? .semibold : .regular)
        let width = { (text: Substring) -> Double in
          text.isEmpty ? 0 : (String(text) as NSString).size(withAttributes: [.font: font]).width
        }
        line += run.lead * size
        word += run.lead * size
        for (index, part) in run.text.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
          if index > 0 {
            widest = max(widest, line)
            longest = max(longest, word)
            line = 0
            word = 0
          }
          line += width(part)
          // A word can go on from one look into the next: `**12**ms`.
          for (place, piece) in part.split(omittingEmptySubsequences: false, whereSeparator: \.isWhitespace).enumerated() {
            if place > 0 {
              longest = max(longest, word)
              word = 0
            }
            word += width(piece)
          }
        }
      }
      return [max(widest, line), max(longest, word)]
    }
  }

  /// One of Apple's symbols in black on a clear square, its letters' size across, as a file: what draws a
  /// reply takes a link's picture as one, and gives it its colour.
  static func symbol(_ name: String, side: Double, isBold: Bool) throws -> URL {
    let folder = URL.cachesDirectory.appending(path: "symbols", directoryHint: .isDirectory)
    let file = folder.appending(path: "\(name)-\(isBold ? "bold" : "plain")-\(Int(side))@3x.png")
    if FileManager.default.fileExists(atPath: file.path) { return file }
    // 13 for letters of 15, as in the SwiftUI app (`InlineLinkDisplay.Metrics`).
    let look = UIImage.SymbolConfiguration(pointSize: side * 13 / 15 * 0.88, weight: isBold ? .semibold : .medium)
    guard let symbol = UIImage(systemName: name, withConfiguration: look)?.withTintColor(.black, renderingMode: .alwaysOriginal) else {
      throw PhonePartsFailure(words: "There’s no symbol called \(name).")
    }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    format.opaque = false
    let square = CGRect(x: 0, y: 0, width: side, height: side)
    let drawn = UIGraphicsImageRenderer(size: square.size, format: format).pngData { _ in
      let scale = min(1, side / max(symbol.size.width, symbol.size.height))
      let size = CGSize(width: symbol.size.width * scale, height: symbol.size.height * scale)
      symbol.draw(in: CGRect(x: square.midX - size.width / 2, y: square.midY - size.height / 2, width: size.width, height: size.height))
    }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try drawn.write(to: file, options: .atomic)
    return file
  }
}
