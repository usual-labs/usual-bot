import ExpoModulesCore
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Lines drawn over a picture and numbered pins. Points run from 0 to 1 across it, so marks land in
/// the same place at any size.
struct MarksRecord: Record {
  @Field var strokes: [[[Double]]] = []
  @Field var pins: [[Double]] = []
}

/// A picture to draw on. The marks are the app's code's: each new one goes there, and comes back in `marks`.
public final class MarkupModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PictureMarkup")
    View(MarkupView.self) {
      Events("onStroke", "onPin")
      Prop("picture") { (view: MarkupView, picture: URL?) in view.show(picture) }
      Prop("marks") { (view: MarkupView, marks: MarksRecord) in view.marks = marks }
      Prop("drops") { (view: MarkupView, drops: Bool) in view.dropsPins = drops }
    }

    // The picture with its marks drawn in, and its new name.
    AsyncFunction("render") { (picture: URL, marks: MarksRecord, name: String) throws -> [String: Any] in
      try MarkupView.render(picture, marks: marks, name: name)
    }
  }
}

final class MarkupView: ExpoView {
  let onStroke = EventDispatcher()
  let onPin = EventDispatcher()
  var marks = MarksRecord() { didSet { marksView.setNeedsDisplay() } }
  /// A tap drops a pin. Otherwise a finger draws.
  var dropsPins = false

  private let pictureView = UIImageView()
  private lazy var marksView = MarksLayer(owner: self)
  fileprivate var drawing: [CGPoint] = []
  /// The longest side of a marked-up picture: plenty for the Bot to read, and small to send.
  private static let maxPixels = 2048

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    pictureView.contentMode = .scaleAspectFit
    marksView.isOpaque = false
    addSubview(pictureView)
    addSubview(marksView)
    isMultipleTouchEnabled = false
  }

  func show(_ file: URL?) {
    guard let file else { return pictureView.image = nil }
    DispatchQueue.global(qos: .userInitiated).async {
      let picture = Self.read(file).map { UIImage(cgImage: $0) }
      DispatchQueue.main.async {
        self.pictureView.image = picture
        self.setNeedsLayout()
      }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard let size = pictureView.image?.size, size.width > 0, size.height > 0 else { return }
    let scale = min(bounds.width / size.width, bounds.height / size.height)
    let fitted = CGSize(width: size.width * scale, height: size.height * scale)
    let frame = CGRect(x: (bounds.width - fitted.width) / 2, y: (bounds.height - fitted.height) / 2, width: fitted.width, height: fitted.height)
    pictureView.frame = frame
    marksView.frame = frame
    marksView.setNeedsDisplay()
  }

  private func unit(_ touch: UITouch) -> CGPoint {
    let point = touch.location(in: marksView)
    let size = marksView.bounds.size
    guard size.width > 0, size.height > 0 else { return .zero }
    return CGPoint(x: min(max(point.x / size.width, 0), 1), y: min(max(point.y / size.height, 0), 1))
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { add(touches, event) }
  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { add(touches, event) }

  private func add(_ touches: Set<UITouch>, _ event: UIEvent?) {
    guard !dropsPins, let touch = touches.first else { return }
    drawing.append(contentsOf: (event?.coalescedTouches(for: touch) ?? [touch]).map(unit))
    marksView.setNeedsDisplay()
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let touch = touches.first else { return }
    if dropsPins {
      let point = unit(touch)
      return onPin(["x": point.x, "y": point.y])
    }
    add(touches, event)
    let points = drawing
    drawing = []
    // Drawn here until the app's code hands it back, or it would blink.
    marks.strokes.append(points.map { [$0.x, $0.y] })
    onStroke(["points": points.map { [$0.x, $0.y] }])
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    drawing = []
    marksView.setNeedsDisplay()
  }

  // MARK: - Drawing, the same here and in what's sent

  private static let ink = UIColor(red: 0.93, green: 0.2, blue: 0.2, alpha: 1)

  static func draw(_ marks: MarksRecord, drawing: [CGPoint], in size: CGSize) {
    let unit = max(size.width, size.height)
    let line = max(unit * 0.006, 2)
    ink.setStroke()
    for stroke in marks.strokes.map({ $0.compactMap { $0.count == 2 ? CGPoint(x: $0[0], y: $0[1]) : nil } }) + [drawing] where !stroke.isEmpty {
      let points = stroke.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) }
      ink.setFill()
      if points.count == 1 {
        UIBezierPath(arcCenter: points[0], radius: line, startAngle: 0, endAngle: 2 * .pi, clockwise: true).fill()
        continue
      }
      let path = UIBezierPath()
      path.move(to: points[0])
      points.dropFirst().forEach(path.addLine)
      path.lineWidth = line
      path.lineCapStyle = .round
      path.lineJoinStyle = .round
      path.stroke()
    }
    let radius = max(unit * 0.022, 11)
    for (index, pin) in marks.pins.enumerated() where pin.count == 2 {
      let center = CGPoint(x: pin[0] * size.width, y: pin[1] * size.height)
      let circle = UIBezierPath(arcCenter: center, radius: radius, startAngle: 0, endAngle: 2 * .pi, clockwise: true)
      ink.setFill()
      circle.fill()
      UIColor.white.setStroke()
      circle.lineWidth = radius * 0.15
      circle.stroke()
      let number = NSAttributedString(
        string: String(index + 1), attributes: [.font: UIFont.systemFont(ofSize: radius * 1.1, weight: .bold), .foregroundColor: UIColor.white])
      let room = number.size()
      number.draw(at: CGPoint(x: center.x - room.width / 2, y: center.y - room.height / 2))
    }
  }

  private static func read(_ file: URL) -> CGImage? {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil) else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  static func render(_ file: URL, marks: MarksRecord, name: String) throws -> [String: Any] {
    guard let picture = read(file) else { throw PhonePartsFailure(words: "This picture can’t be marked up. You can still send it as it is.") }
    let isPNG = (name as NSString).pathExtension.lowercased() == "png"
    let size = CGSize(width: picture.width, height: picture.height)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let renderer = UIGraphicsImageRenderer(size: size, format: format)
    let work = { (_: UIGraphicsImageRendererContext) -> Void in
      UIImage(cgImage: picture).draw(in: CGRect(origin: .zero, size: size))
      draw(marks, drawing: [], in: size)
    }
    let data = isPNG ? renderer.pngData(actions: work) : renderer.jpegData(withCompressionQuality: 0.9, actions: work)
    let base = (name as NSString).deletingPathExtension
    let place = URL.temporaryDirectory.appending(path: "marked-\(UUID().uuidString.prefix(8)).\(isPNG ? "png" : "jpg")")
    try data.write(to: place)
    return ["uri": place.absoluteString, "name": (base.isEmpty ? "Picture" : base) + (isPNG ? ".png" : ".jpg"), "bytes": data.count]
  }
}

private final class MarksLayer: UIView {
  private weak var owner: MarkupView?

  init(owner: MarkupView) {
    self.owner = owner
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    contentMode = .redraw
  }

  required init?(coder: NSCoder) { nil }

  override func draw(_ rect: CGRect) {
    guard let owner else { return }
    MarkupView.draw(owner.marks, drawing: owner.drawing, in: bounds.size)
  }
}
