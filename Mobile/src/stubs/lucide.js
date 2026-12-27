// Every icon is the same nothing: the phone's screens draw their own.
module.exports = new Proxy({ __esModule: true }, { get: (target, name) => (name in target ? target[name] : () => null) })
