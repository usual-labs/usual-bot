import UIKit

/// Round pictures drawn together on nothing, as `src/kit/Avatar.tsx` does on screen.
enum Faces {
  static func draw(_ faces: [FaceRecord], side: Double, name: String) throws -> URL {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let whole = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { drawing in
      for face in faces {
        let circle = CGRect(x: face.left * side, y: face.top * side, width: face.side * side, height: face.side * side)
        if face.gap > 0 {
          drawing.cgContext.setBlendMode(.clear)
          drawing.cgContext.fillEllipse(in: circle.insetBy(dx: -face.gap * side, dy: -face.gap * side))
          drawing.cgContext.setBlendMode(.normal)
        }
        drawing.cgContext.saveGState()
        UIBezierPath(ovalIn: circle).addClip()
        color(face.ground).setFill()
        drawing.fill(circle)
        if let picture = image(face.picture), picture.size.width > 0, picture.size.height > 0 {
          // Its longer side fills the circle, times `zoom`.
          let scale = circle.width * face.zoom / max(picture.size.width, picture.size.height)
          let size = CGSize(width: picture.size.width * scale, height: picture.size.height * scale)
          picture.draw(
            in: CGRect(
              x: circle.midX - size.width / 2 + face.right * circle.width, y: circle.midY - size.height / 2 + face.down * circle.height,
              width: size.width, height: size.height))
        }
        drawing.cgContext.restoreGState()
      }
    }
    let folder = URL.cachesDirectory.appending(path: "faces", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appending(path: "\(name).png")
    try whole.write(to: file, options: .atomic)
    return file
  }

  private static func image(_ address: String) -> UIImage? {
    if address.hasPrefix("data:"), let comma = address.firstIndex(of: ",") {
      return Data(base64Encoded: String(address[address.index(after: comma)...]), options: .ignoreUnknownCharacters).flatMap(UIImage.init(data:))
    }
    return URL(string: address).flatMap { UIImage(contentsOfFile: $0.path) }
  }

  private static func color(_ hex: String) -> UIColor {
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0xFFFFFF
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255, blue: CGFloat(value & 0xFF) / 255, alpha: 1)
  }
}
