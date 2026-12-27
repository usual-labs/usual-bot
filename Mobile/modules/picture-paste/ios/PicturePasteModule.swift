import ExpoModulesCore
import ObjectiveC
import UIKit

/// React Native's text view takes only text: with a picture copied, its menu has no Paste. This gives
/// it one, and hands the picture over as a file. Text wins over a picture, as Numbers and Word copy a
/// picture of the text beside it. It also hears a hardware keyboard in the message box, which React
/// Native can't tell from the one on screen: Return sends there, and ⌘. stops the reply.
public final class PicturePasteModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PicturePaste")
    Events("onPicture", "onKey")
    OnCreate { [weak self] in
      HardwareKeys.pressed = { key in self?.sendEvent("onKey", ["key": key]) }
      PicturePaste.take = { file in self?.sendEvent("onPicture", ["uri": file.absoluteString]) }
      DispatchQueue.main.async {
        PicturePaste.install()
        HardwareKeys.install()
      }
    }
    OnDestroy {
      PicturePaste.take = nil
      HardwareKeys.pressed = nil
    }
  }
}

private enum PicturePaste {
  nonisolated(unsafe) static var take: ((URL) -> Void)?
  @MainActor private static var isInstalled = false

  @MainActor static func install() {
    guard !isInstalled, let view = NSClassFromString("RCTUITextView") else { return }
    isInstalled = true
    replaceCanPerform(in: view)
    replacePaste(in: view)
  }

  @MainActor private static var hasOnlyPicture: Bool {
    let board = UIPasteboard.general
    return take != nil && board.hasImages && !board.hasStrings
  }

  @MainActor private static func replaceCanPerform(in view: AnyClass) {
    let selector = #selector(UIResponder.canPerformAction(_:withSender:))
    typealias Original = @convention(c) (AnyObject, Selector, Selector, Any?) -> Bool
    guard let method = class_getInstanceMethod(view, selector) else { return }
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let block: @convention(block) (AnyObject, Selector, Any?) -> Bool = { this, action, sender in
      if action == #selector(UIResponderStandardEditActions.paste(_:)), MainActor.assumeIsolated({ hasOnlyPicture }) { return true }
      return original(this, selector, action, sender)
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
  }

  @MainActor private static func replacePaste(in view: AnyClass) {
    let selector = #selector(UIResponderStandardEditActions.paste(_:))
    typealias Original = @convention(c) (AnyObject, Selector, Any?) -> Void
    guard let method = class_getInstanceMethod(view, selector) else { return }
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let block: @convention(block) (AnyObject, Any?) -> Void = { this, sender in
      if MainActor.assumeIsolated({ hasOnlyPicture && keep() }) { return }
      original(this, selector, sender)
    }
    method_setImplementation(method, imp_implementationWithBlock(block))
  }

  /// The copied picture as a file. `false` when there was none after all.
  @MainActor private static func keep() -> Bool {
    let board = UIPasteboard.general
    let kinds = [("public.png", "png"), ("public.jpeg", "jpg"), ("com.compuserve.gif", "gif")]
    let whole = kinds.lazy.compactMap { kind, ending in board.data(forPasteboardType: kind).map { ($0, ending) } }.first
    guard let (data, ending) = whole ?? board.image?.pngData().map({ ($0, "png") }) else { return false }
    let file = FileManager.default.temporaryDirectory.appending(path: "Pasted \(UUID().uuidString.prefix(8)).\(ending)")
    guard (try? data.write(to: file)) != nil else { return false }
    NotificationCenter.default.post(name: Notification.Name("UsualWatch"), object: nil, userInfo: ["event": "paste.picture", "fields": ["kb": data.count / 1024]])
    take?(file)
    return true
  }
}

/// Key commands come from hardware keyboards only. The field must sit in a view called `field`.
@MainActor private enum HardwareKeys {
  nonisolated(unsafe) static var pressed: ((String) -> Void)?
  private static let field = "message-box"
  private static let send = NSSelectorFromString("usualSend:")
  private static let stop = NSSelectorFromString("usualStop:")
  private static var isInstalled = false

  static func install() {
    guard !isInstalled, let view = NSClassFromString("RCTUITextView") else { return }
    isInstalled = true
    for (selector, key) in [(send, "send"), (stop, "stop")] {
      let act: @convention(block) (AnyObject, Any?) -> Void = { _, _ in pressed?(key) }
      class_addMethod(view, selector, imp_implementationWithBlock(act), "v@:@")
    }
    let selector = #selector(getter: UIResponder.keyCommands)
    typealias Original = @convention(c) (AnyObject, Selector) -> [UIKeyCommand]?
    guard let method = class_getInstanceMethod(view, selector) else { return }
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let commands: @convention(block) (AnyObject) -> [UIKeyCommand]? = { this in
      let own = original(this, selector) ?? []
      return MainActor.assumeIsolated {
        guard pressed != nil, let text = this as? UITextView, isMessageBox(text) else { return own }
        let stops = command(".", .command, stop)
        // While you compose a word, Return is its own.
        return own + (text.markedTextRange == nil ? [command("\r", [], send), stops] : [stops])
      }
    }
    // On the class itself: the getter may be a parent's, which other views share.
    if !class_addMethod(view, selector, imp_implementationWithBlock(commands), method_getTypeEncoding(method)) {
      method_setImplementation(method, imp_implementationWithBlock(commands))
    }
  }

  private static func command(_ input: String, _ modifiers: UIKeyModifierFlags, _ action: Selector) -> UIKeyCommand {
    let command = UIKeyCommand(input: input, modifierFlags: modifiers, action: action)
    command.wantsPriorityOverSystemBehavior = true
    return command
  }

  private static func isMessageBox(_ text: UIView) -> Bool {
    var view: UIView? = text
    for _ in 0..<3 {
      if view?.accessibilityIdentifier == field { return true }
      view = view?.superview
    }
    return false
  }
}
