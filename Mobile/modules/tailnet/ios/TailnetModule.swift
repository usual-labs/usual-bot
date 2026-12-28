import ExpoModulesCore
import Network
import UIKit
import WebKit

/// What `index.ts` calls: the app's own Tailscale device (`Tailnet.swift`, the SwiftUI app's file),
/// and HTTP and sockets through it, since React Native's own only take the phone's network.
public final class TailnetModule: Module, @unchecked Sendable {
  private lazy var tailnet = Tailnet(
    directory: .applicationSupportDirectory.appending(path: "Tailscale", directoryHint: .isDirectory),
    // Beside the real app's `usual-bot-iphone`: each is a device of its own on the tailnet.
    hostName: "usual-bot-trial-iphone", logFile: .cachesDirectory.appending(path: "tailscale.log"))
  private var listener: Task<Void, Never>?
  private let sockets = Sockets()
  private lazy var way = Way(tailnet: tailnet) { [weak self] ms, found in self?.sendEvent("onNeighbours", ["ms": ms, "found": found]) }

  public func definition() -> ModuleDefinition {
    Name("BuiltInTailnet")
    Events("onState", "onSocket", "onNeighbours")

    OnCreate { [weak self] in
      guard let self else { return }
      self.sockets.tell = { [weak self] in self?.sendEvent("onSocket", $0) }
      let states = self.tailnet.states
      self.listener = Task { [weak self] in
        for await state in states { self?.sendEvent("onState", Self.words(state)) }
      }
    }
    OnDestroy {
      self.listener?.cancel()
      self.sockets.closeAll()
    }

    // Starts it, if it isn't running, and waits: for the first sign-in too.
    AsyncFunction("start") { () async throws in _ = try await self.tailnet.session() }
    // On the main queue: the time asked for begins before what `index.ts`'s caller gives back next ends.
    AsyncFunction("stop") { MainActor.assumeIsolated { self.close { await $0.stop() } } }.runOnQueue(.main)
    AsyncFunction("suspend") { MainActor.assumeIsolated { self.close { await $0.suspend() } } }.runOnQueue(.main)
    AsyncFunction("signOut") { () async throws in try await self.tailnet.signOut() }

    AsyncFunction("request") { (url: URL, method: String, headers: [String: String], body: Data?, follows: Bool) async throws -> [String: Any] in
      let (data, response) = try await self.way.session().data(
        for: Self.request(url, method: method, headers: headers, body: body), delegate: follows ? nil : StaysPut())
      let answer = response as? HTTPURLResponse
      return [
        "status": answer?.statusCode ?? 0, "headers": Self.headers(of: answer), "body": data.base64EncodedString(),
        "url": answer?.url?.absoluteString ?? url.absoluteString,
      ]
    }

    // For pictures and files, whose bytes needn't pass through the app's code.
    AsyncFunction("download") { (url: URL, headers: [String: String], place: URL) async throws -> Int in
      let (file, response) = try await self.way.session().download(for: Self.request(url, method: "GET", headers: headers, body: nil))
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard (200..<300).contains(status) else { return status }
      try FileManager.default.createDirectory(at: place.deletingLastPathComponent(), withIntermediateDirectories: true)
      try? FileManager.default.removeItem(at: place)
      try FileManager.default.moveItem(at: file, to: place)
      return status
    }

    AsyncFunction("openSocket") { (id: Int, url: URL, headers: [String: String]) async in
      do {
        self.sockets.open(id, Self.request(url, method: "GET", headers: headers, body: nil), on: try await self.way.session())
      } catch {
        self.sockets.failed(id, error)
      }
    }
    AsyncFunction("sendText") { (id: Int, text: String) in self.sockets.send(id, .string(text)) }
    AsyncFunction("sendData") { (id: Int, data: Data) in self.sockets.send(id, .data(data)) }
    AsyncFunction("closeSocket") { (id: Int, code: Int, reason: String) in self.sockets.close(id, code: code, reason: reason) }

    // A web page's own requests, for a Bot's computer: every web view's, so only while it's shown.
    AsyncFunction("proxyPages") { (on: Bool) async throws in
      let proxies = on ? try await self.way.session().configuration.proxyConfigurations : []
      await MainActor.run { WKWebsiteDataStore.default().proxyConfigurations = proxies }
    }
  }

  /// Keeps iOS from putting the app to sleep until the node has closed: one frozen halfway holds a
  /// lock, and Tailscale ends the app for that once it wakes.
  @MainActor private func close(_ how: @escaping @Sendable (Tailnet) async -> Void) {
    let time = BackgroundTime(
      begin: { name, expired in
        UIApplication.shared.beginBackgroundTask(withName: name) { MainActor.assumeIsolated { expired() } }.rawValue
      },
      end: { UIApplication.shared.endBackgroundTask(UIBackgroundTaskIdentifier(rawValue: $0)) })
    time.hold("Tailscale stop") { [tailnet] in await how(tailnet) }
  }

  private static func request(_ url: URL, method: String, headers: [String: String], body: Data?) -> URLRequest {
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.httpBody = body
    request.httpShouldHandleCookies = false
    request.cachePolicy = .reloadIgnoringLocalCacheData
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    return request
  }

  private static func headers(of response: HTTPURLResponse?) -> [String: String] {
    var headers: [String: String] = [:]
    for (name, value) in response?.allHeaderFields ?? [:] { headers["\(name)".lowercased()] = "\(value)" }
    return headers
  }

  private static func words(_ state: Tailnet.State) -> [String: Any] {
    switch state {
    case .stopped: ["kind": "stopped"]
    case .starting: ["kind": "starting"]
    case .needsLogin(let page): ["kind": "needsLogin", "page": page.absoluteString]
    case .running(let device): ["kind": "running", "name": device.name, "address": device.address ?? ""]
    case .failed(let reason): ["kind": "failed", "reason": reason]
    }
  }
}

/// The tailnet once it can reach something. Tailscale says it runs as soon as it has read what it kept
/// on disk, a few tenths of a second before it hears which machines there are. What's sent in between
/// goes out over the phone's own network, where nobody answers, and gives up five seconds later.
private actor Way {
  private let tailnet: Tailnet
  private let heard: @Sendable (_ ms: Int, _ found: Bool) -> Void
  private var known: ObjectIdentifier?
  private let longest: Duration = .seconds(3)

  init(tailnet: Tailnet, heard: @escaping @Sendable (Int, Bool) -> Void) {
    self.tailnet = tailnet
    self.heard = heard
  }

  func session() async throws -> URLSession {
    let session = try await tailnet.session()
    let id = ObjectIdentifier(session)
    guard known != id else { return session }
    let clock = ContinuousClock()
    let from = clock.now
    var found = await !tailnet.peers().isEmpty
    while !found, known != id, clock.now - from < longest {
      try await Task.sleep(for: .milliseconds(40))
      found = await !tailnet.peers().isEmpty
    }
    // The first of those waiting says how long it was.
    if known != id {
      known = id
      heard(Int((clock.now - from) / .milliseconds(1)), found)
    }
    return session
  }
}

/// Gives a redirect back as the answer, for a sign-in that reads where it points.
private final class StaysPut: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> URLRequest? { nil }
}

/// The open sockets, by the number the app's code gave each.
private final class Sockets: @unchecked Sendable {
  var tell: (([String: Any]) -> Void)?
  private let lock = NSLock()
  private var open: [Int: URLSessionWebSocketTask] = [:]

  func open(_ id: Int, _ request: URLRequest, on session: URLSession) {
    let task = session.webSocketTask(with: request)
    task.maximumMessageSize = 64 * 1024 * 1024
    let watcher = SocketWatcher { [weak self] event in self?.heard(id, event) }
    task.delegate = watcher
    lock.withLock { open[id] = task }
    task.resume()
    receive(id, task)
  }

  func send(_ id: Int, _ message: URLSessionWebSocketTask.Message) {
    lock.withLock { open[id] }?.send(message) { _ in }
  }

  func close(_ id: Int, code: Int, reason: String) {
    guard let task = lock.withLock({ open[id] }) else { return }
    task.cancel(with: URLSessionWebSocketTask.CloseCode(rawValue: code) ?? .normalClosure, reason: Data(reason.utf8))
    ended(id, code: code, reason: reason)
  }

  func closeAll() {
    for task in lock.withLock({ open.values.map { $0 } }) { task.cancel() }
    lock.withLock { open = [:] }
  }

  func failed(_ id: Int, _ error: any Error) {
    tell?(["id": id, "kind": "close", "code": 1006, "reason": error.localizedDescription])
  }

  private func receive(_ id: Int, _ task: URLSessionWebSocketTask) {
    task.receive { [weak self] result in
      guard let self else { return }
      switch result {
      case .success(.string(let text)): self.tell?(["id": id, "kind": "text", "data": text])
      case .success(.data(let data)): self.tell?(["id": id, "kind": "data", "data": data.base64EncodedString()])
      case .failure(let error):
        // The gateway's own close, when it said one; an upgrade it refused has a status instead.
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        let refusal = status >= 400 ? "bad response code \(status)" : error.localizedDescription
        let reason = task.closeReason.map { String(decoding: $0, as: UTF8.self) } ?? refusal
        return self.ended(id, code: task.closeCode == .invalid ? 1006 : task.closeCode.rawValue, reason: reason)
      @unknown default: break
      }
      self.receive(id, task)
    }
  }

  private func heard(_ id: Int, _ event: SocketWatcher.Event) {
    switch event {
    case .opened: tell?(["id": id, "kind": "open"])
    case .closed(let code, let reason): ended(id, code: code, reason: reason)
    }
  }

  /// Said once, whoever hears it first.
  private func ended(_ id: Int, code: Int, reason: String) {
    guard lock.withLock({ open.removeValue(forKey: id) }) != nil else { return }
    tell?(["id": id, "kind": "close", "code": code, "reason": reason])
  }
}

private final class SocketWatcher: NSObject, URLSessionWebSocketDelegate {
  enum Event {
    case opened
    case closed(Int, String)
  }
  private let heard: @Sendable (Event) -> Void

  init(heard: @escaping @Sendable (Event) -> Void) { self.heard = heard }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
    heard(.opened)
  }

  func urlSession(
    _ session: URLSession, webSocketTask: URLSessionWebSocketTask,
    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?
  ) {
    heard(.closed(closeCode.rawValue, reason.map { String(decoding: $0, as: UTF8.self) } ?? ""))
  }
}
