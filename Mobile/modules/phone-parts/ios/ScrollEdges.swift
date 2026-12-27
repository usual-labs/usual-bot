import ExpoModulesCore
import UIKit

/// Fades what scrolls under the bars of the list beside it. The screens library asks this of the list a
/// screen opens with, and a chat's list is made after that, and again each time its chat loads.
public final class ScrollEdgesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ScrollEdges")
    View(ScrollEdgesView.self) {
      Prop("list") { (view: ScrollEdgesView, _: String) in view.soften() }
    }
  }
}

final class ScrollEdgesView: ExpoView {
  override func didMoveToWindow() {
    super.didMoveToWindow()
    soften()
  }

  func soften() {
    // Once the new list is in place.
    DispatchQueue.main.async { [weak self] in
      guard #available(iOS 26, *), let list = self?.superview.flatMap(Self.list) else { return }
      list.topEdgeEffect.style = .soft
      list.bottomEdgeEffect.style = .soft
    }
  }

  private static func list(in view: UIView) -> UIScrollView? {
    var near = view.subviews
    while !near.isEmpty {
      if let list = near.lazy.compactMap({ $0 as? UIScrollView }).first { return list }
      near = near.flatMap(\.subviews)
    }
    return nil
  }
}
