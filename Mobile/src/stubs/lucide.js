// The web's icons, by name: each is an empty component that says which one it is (`kit/symbols.ts`).
const icons = {}
module.exports = new Proxy(
  { __esModule: true },
  {
    get(target, name) {
      if (name in target || typeof name !== 'string') return target[name]
      return (icons[name] ??= Object.assign(() => null, { lucide: name }))
    }
  }
)
