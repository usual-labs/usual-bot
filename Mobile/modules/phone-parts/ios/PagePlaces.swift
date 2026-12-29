import UIKit

/// Puts a page back where you had scrolled it when you return to the app. As you leave, iOS draws the
/// app for its switcher, for a moment with no room kept for the bar at the top. The page moves by the
/// bar's height, and nothing moves it back until you touch it.
@MainActor final class PagePlaces {
  static let shared = PagePlaces()
  /// Says by how many points each was off.
  var tell: ((CGFloat) -> Void)?
  private struct Place {
    weak var page: UIScrollView?
    let offset: CGPoint
    let inset: UIEdgeInsets
    let content: CGSize
    let size: CGSize
  }
  private var places: [Place] = []
  private var link: CADisplayLink?
  private var ends: CFTimeInterval = 0
  private var isWatching = false

  func watch() {
    guard !isWatching else { return }
    isWatching = true
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(leaves), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(returns), name: UIApplication.willEnterForegroundNotification, object: nil)
    center.addObserver(self, selector: #selector(returns), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  @objc private func leaves() {
    stop()
    places = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).flatMap(Self.pages).map {
      Place(page: $0, offset: $0.contentOffset, inset: $0.adjustedContentInset, content: $0.contentSize, size: $0.bounds.size)
    }
  }

  /// Each frame for a moment: the bar's room comes back some frames after the app does.
  @objc private func returns() {
    guard !places.isEmpty else { return }
    ends = CACurrentMediaTime() + 0.6
    guard link == nil else { return }
    link = CADisplayLink(target: self, selector: #selector(look))
    link?.add(to: .main, forMode: .common)
  }

  @objc private func look() {
    places.removeAll { place in
      guard let page = place.page, page.window != nil, !page.isTracking, !page.isDecelerating else { return true }
      guard page.adjustedContentInset == place.inset, page.contentSize == place.content, page.bounds.size == place.size else { return false }
      let off = page.contentOffset.y - place.offset.y
      guard abs(off) > 0.5 else { return false }
      page.setContentOffset(place.offset, animated: false)
      tell?(off)
      return false
    }
    if places.isEmpty || CACurrentMediaTime() > ends { stop() }
  }

  private func stop() {
    link?.invalidate()
    link = nil
    places = []
  }

  /// The ones that keep clear of the bars by themselves. A chat's list does its own keeping.
  private static func pages(in view: UIView) -> [UIScrollView] {
    view.subviews.flatMap { child -> [UIScrollView] in
      if let page = child as? UIScrollView, page.contentInsetAdjustmentBehavior != .never { return [page] + pages(in: page) }
      return pages(in: child)
    }
  }
}
