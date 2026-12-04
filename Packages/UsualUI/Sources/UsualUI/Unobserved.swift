/// State a view keeps without drawing again when it changes: for what `onChange` brings up to
/// date that the body already works out for itself, where the change would only run the body a
/// second time on every switch of chat.
@MainActor final class Unobserved<Value> {
    var value: Value

    init(_ value: Value) { self.value = value }
}
