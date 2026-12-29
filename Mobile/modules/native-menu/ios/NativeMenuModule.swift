import ExpoModulesCore
import UIKit

struct MenuItemRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var detail: String?
  @Field var symbol: String?
  @Field var isDestructive: Bool = false
  @Field var isDisabled: Bool = false
  @Field var isOn: Bool = false
  /// A menu of its own, or with `isInline` a group between lines.
  @Field var items: [MenuItemRecord]?
  @Field var isInline: Bool = false
}

/// The menus of iOS over whatever is drawn inside: opened by a tap, or by touching and holding.
public final class NativeMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NativeMenu")
    View(NativeMenuView.self) {
      Events("onChoose", "onShown")
      Prop("items") { (view: NativeMenuView, items: [MenuItemRecord]) in view.items = items }
      Prop("title") { (view: NativeMenuView, title: String?) in view.title = title ?? "" }
      Prop("holds") { (view: NativeMenuView, holds: Bool) in view.holds = holds }
      Prop("corner") { (view: NativeMenuView, corner: Double) in view.corner = corner }
      Prop("label") { (view: NativeMenuView, label: String?) in view.label = label }
    }
  }
}

final class NativeMenuView: ExpoView, UIContextMenuInteractionDelegate {
  let onChoose = EventDispatcher()
  let onShown = EventDispatcher()
  var items: [MenuItemRecord] = [] { didSet { refresh() } }
  var title = "" { didSet { refresh() } }
  /// Touch and hold opens it, and what's inside keeps its taps. Otherwise a tap anywhere does.
  var holds = false { didSet { refresh() } }
  /// The lifted picture's corners.
  var corner = 0.0
  var label: String? { didSet { button.accessibilityLabel = label } }

  private lazy var hold = UIContextMenuInteraction(delegate: self)
  private lazy var button: UIButton = {
    let button = MenuButton(type: .custom)
    button.showsMenuAsPrimaryAction = true
    button.shown = { [weak self] in self?.onShown() }
    return button
  }()

  private func refresh() {
    if holds {
      button.removeFromSuperview()
      if hold.view == nil { addInteraction(hold) }
    } else {
      if hold.view != nil { removeInteraction(hold) }
      button.menu = menu
      button.isEnabled = !items.isEmpty
      if button.superview == nil { addSubview(button) }
    }
    isAccessibilityElement = false
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
    if !holds { bringSubviewToFront(button) }
  }

  private var menu: UIMenu { UIMenu(title: title, children: items.map(element)) }

  private func element(_ item: MenuItemRecord) -> UIMenuElement {
    let image = item.symbol.flatMap { UIImage(systemName: $0) }
    if let items = item.items {
      let menu = UIMenu(title: item.title, image: image, options: item.isInline ? .displayInline : [], children: items.map(element))
      menu.subtitle = item.detail
      return menu
    }
    var attributes: UIMenuElement.Attributes = []
    if item.isDestructive { attributes.insert(.destructive) }
    if item.isDisabled { attributes.insert(.disabled) }
    return UIAction(title: item.title, subtitle: item.detail, image: image, attributes: attributes, state: item.isOn ? .on : .off) { [weak self] _ in
      self?.onChoose(["id": item.id])
    }
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
    guard !items.isEmpty else { return nil }
    onShown()
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in self?.menu }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration, highlightPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    let look = UIPreviewParameters()
    look.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: corner)
    look.backgroundColor = .clear
    return UITargetedPreview(view: self, parameters: look)
  }
}

private final class MenuButton: UIButton {
  var shown: (() -> Void)?

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, willDisplayMenuFor configuration: UIContextMenuConfiguration, animator: (any UIContextMenuInteractionAnimating)?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    shown?()
  }
}
