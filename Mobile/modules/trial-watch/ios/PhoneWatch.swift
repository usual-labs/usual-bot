import ExpoModulesCore
import MetricKit
import Network
import UIKit

/// Starts the log before anything else of the app's.
public final class TrialWatchSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    PhoneWatch.shared.start(application)
    return true
  }
}

/// What the phone does around the app: on screen or not, locked, its network, heat, battery and
/// memory, whether the app froze, and how the launch before this one ended.
@MainActor
final class PhoneWatch: NSObject {
  static let shared = PhoneWatch()
  private static let everySeconds = 10
  nonisolated private static let endKey = "trialWatch.running"

  private let log = WatchLog.shared
  private let queue = DispatchQueue(label: "usualbot.watch.phone", qos: .utility)
  private let paths = NWPathMonitor()
  private var sampler: DispatchSourceTimer?
  private var state = "starting"
  private var lastCPU: (used: Double, at: Double)?

  func start(_ application: UIApplication) {
    let ended = UserDefaults.standard.string(forKey: Self.endKey)
    log.note(
      "app.launch",
      [
        "since_start_ms": Int(Self.sinceProcessStart * 1000), "background": application.applicationState == .background,
        "system": UIDevice.current.systemVersion, "build": Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "",
        "model": Self.model,
      ])
    // iOS ends an app that's off screen whenever it needs the room, so only `front` is a surprise.
    if let ended { log.note("app.previous_end", ["while": ended]) }
    GoOutput.start()
    remember("starting")
    UIDevice.current.isBatteryMonitoringEnabled = true
    followApp()
    followNetwork()
    MainThreadWatch.shared.start()
    MXMetricManager.shared.add(CrashReports.shared)
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + 2, repeating: .seconds(Self.everySeconds), leeway: .seconds(1))
    timer.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.sample() } }
    timer.resume()
    sampler = timer
  }

  func sample() {
    let device = UIDevice.current
    let info = ProcessInfo.processInfo
    var fields: [String: Any] = [
      "memory_mb": Int(Self.memory / 1_048_576), "heat": Self.name(info.thermalState), "low_power": info.isLowPowerModeEnabled,
      "state": state, "charging": device.batteryState == .charging || device.batteryState == .full,
    ]
    if device.batteryLevel >= 0 { fields["battery"] = Int((device.batteryLevel * 100).rounded()) }
    let now = info.systemUptime
    let used = Self.processorSeconds
    if let last = lastCPU, now > last.at { fields["cpu"] = (used - last.used) / (now - last.at) * 100 }
    lastCPU = (used, now)
    log.note("sample", fields)
    GoOutput.trim()
  }

  // MARK: - The app and the phone

  private func followApp() {
    let events: [(Notification.Name, String, String?)] = [
      (UIApplication.didBecomeActiveNotification, "app.front", "front"),
      (UIApplication.willResignActiveNotification, "app.covered", "covered"),
      (UIApplication.didEnterBackgroundNotification, "app.back", "back"),
      (UIApplication.willEnterForegroundNotification, "app.returning", "front"),
      (UIApplication.didReceiveMemoryWarningNotification, "problem.memory", nil),
      (UIApplication.protectedDataWillBecomeUnavailableNotification, "phone.locked", nil),
      (UIApplication.protectedDataDidBecomeAvailableNotification, "phone.unlocked", nil),
      (UIApplication.significantTimeChangeNotification, "phone.time_changed", nil),
      (UIApplication.userDidTakeScreenshotNotification, "phone.screenshot", nil),
      (UIDevice.batteryStateDidChangeNotification, "phone.power", nil),
      (ProcessInfo.thermalStateDidChangeNotification, "phone.heat", nil),
      (Notification.Name.NSProcessInfoPowerStateDidChange, "phone.low_power", nil),
      (UIContentSizeCategory.didChangeNotification, "phone.text_size", nil),
      (UIAccessibility.voiceOverStatusDidChangeNotification, "phone.voiceover", nil),
    ]
    for (name, event, becomes) in events {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        MainActor.assumeIsolated { self?.happened(event, becomes: becomes) }
      }
    }
    NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
      WatchLog.shared.note("app.ending")
      UserDefaults.standard.removeObject(forKey: Self.endKey)
      WatchLog.shared.settle()
    }
  }

  private func happened(_ event: String, becomes: String?) {
    var fields: [String: Any] = [:]
    switch event {
    case "phone.heat": fields["heat"] = Self.name(ProcessInfo.processInfo.thermalState)
    case "phone.low_power": fields["on"] = ProcessInfo.processInfo.isLowPowerModeEnabled
    case "phone.voiceover": fields["on"] = UIAccessibility.isVoiceOverRunning
    case "phone.text_size": fields["size"] = UIApplication.shared.preferredContentSizeCategory.rawValue
    case "app.back": fields["left_s"] = min(999, Int(min(999, UIApplication.shared.backgroundTimeRemaining)))
    default: break
    }
    log.note(event, fields)
    guard let becomes else { return }
    state = becomes
    remember(becomes)
    MainThreadWatch.shared.isOnScreen = becomes == "front"
    sample()
  }

  private func remember(_ state: String) {
    UserDefaults.standard.set(state, forKey: Self.endKey)
  }

  private func followNetwork() {
    paths.pathUpdateHandler = { path in
      let kinds: [(NWInterface.InterfaceType, String)] = [(.wifi, "wifi"), (.cellular, "mobile"), (.wiredEthernet, "wired")]
      let kind = kinds.first { path.usesInterfaceType($0.0) }?.1 ?? (path.status == .satisfied ? "other" : "none")
      WatchLog.shared.note(
        "network.path",
        [
          "kind": kind, "works": path.status == .satisfied, "expensive": path.isExpensive, "constrained": path.isConstrained,
          "tunnel": path.availableInterfaces.contains { $0.type == .other },
        ])
    }
    paths.start(queue: queue)
  }

  // MARK: - Numbers

  private static func name(_ state: ProcessInfo.ThermalState) -> String {
    switch state {
    case .nominal: "nominal"
    case .fair: "fair"
    case .serious: "serious"
    case .critical: "critical"
    @unknown default: "unknown"
    }
  }

  /// What iOS counts against the app, and ends it for.
  private static var memory: UInt64 {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let result = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return result == KERN_SUCCESS ? info.phys_footprint : 0
  }

  private static var processorSeconds: Double {
    var usage = rusage()
    guard getrusage(RUSAGE_SELF, &usage) == 0 else { return 0 }
    let seconds = { (time: timeval) in Double(time.tv_sec) + Double(time.tv_usec) / 1_000_000 }
    return seconds(usage.ru_utime) + seconds(usage.ru_stime)
  }

  private static var sinceProcessStart: Double {
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var name = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    guard sysctl(&name, 4, &info, &size, nil, 0) == 0 else { return 0 }
    let start = info.kp_proc.p_starttime
    return Date().timeIntervalSince1970 - Double(start.tv_sec) - Double(start.tv_usec) / 1_000_000
  }

  private static var model: String {
    var system = utsname()
    uname(&system)
    return withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
  }
}

/// How long each pass of the main thread took: one that takes too long is a freeze you can feel. It
/// only looks when there was work, so it costs nothing while the app rests.
final class MainThreadWatch: @unchecked Sendable {
  static let shared = MainThreadWatch()
  private static let tooLong = 0.2
  /// A freeze this long is written while it lasts, as iOS may end the app before it's over.
  private static let stuck = 3.0

  private let lock = NSLock()
  private var busySince: Double?
  private var toldStuck = false
  private var isWatching = true
  private var timer: DispatchSourceTimer?

  var isOnScreen: Bool {
    get { lock.withLock { isWatching } }
    set { lock.withLock { isWatching = newValue } }
  }

  func start() {
    let moments: CFRunLoopActivity = [.afterWaiting, .beforeWaiting]
    let observer = CFRunLoopObserverCreateWithHandler(nil, moments.rawValue, true, 0) { [weak self] _, moment in
      self?.passed(working: moment == .afterWaiting)
    }
    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    let timer = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
    timer.schedule(deadline: .now() + 5, repeating: 2, leeway: .seconds(1))
    timer.setEventHandler { [weak self] in self?.look() }
    timer.resume()
    self.timer = timer
  }

  private static var now: Double { ProcessInfo.processInfo.systemUptime }

  private func passed(working: Bool) {
    let took = lock.withLock { () -> Double in
      defer {
        busySince = working ? Self.now : nil
        toldStuck = false
      }
      guard !working, isWatching, let busySince else { return 0 }
      return Self.now - busySince
    }
    if took >= Self.tooLong { WatchLog.shared.note("hang", ["ms": Int(took * 1000)]) }
  }

  private func look() {
    let stuckFor = lock.withLock { () -> Double in
      guard isWatching, !toldStuck, let busySince, Self.now - busySince > Self.stuck else { return 0 }
      toldStuck = true
      return Self.now - busySince
    }
    if stuckFor > 0 { WatchLog.shared.note("hang.now", ["ms": Int(stuckFor * 1000)]) }
  }
}

/// The frames drawn while something moves, and how many came late. Runs only between `start` and
/// `stop`: a display link that always runs would itself use the battery.
@MainActor
final class FrameWatch: NSObject {
  static let shared = FrameWatch()
  private var link: CADisplayLink?
  private var began = 0.0
  private var last = 0.0
  private var frames = 0
  private var late = 0
  private var worst = 0.0

  func start() {
    guard link == nil else { return }
    (began, last, frames, late, worst) = (CACurrentMediaTime(), 0, 0, 0, 0)
    let link = CADisplayLink(target: self, selector: #selector(drew))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() -> [String: Any] {
    link?.invalidate()
    link = nil
    let ms = (CACurrentMediaTime() - began) * 1000
    return [
      "ms": Int(ms), "frames": frames, "late": late, "late_percent": frames > 0 ? Double(late) / Double(frames + late) * 100 : 0,
      "worst_ms": Int(worst * 1000),
    ]
  }

  @objc private func drew(_ link: CADisplayLink) {
    defer { last = link.timestamp }
    guard last > 0 else { return }
    let gap = link.timestamp - last
    frames += 1
    worst = max(worst, gap)
    // A frame that took the place of others counts each it pushed out.
    late += max(0, Int((gap / max(link.duration, 1.0 / 120)).rounded()) - 1)
  }
}

/// iOS's own reports of crashes and long freezes, which come the next time the app starts. Kept beside
/// the log as they come.
final class CrashReports: NSObject, MXMetricManagerSubscriber {
  static let shared = CrashReports()

  func didReceive(_ payloads: [MXDiagnosticPayload]) {
    for payload in payloads {
      let counts = [
        "crash": payload.crashDiagnostics?.count ?? 0, "hang": payload.hangDiagnostics?.count ?? 0,
        "processor": payload.cpuExceptionDiagnostics?.count ?? 0, "disk": payload.diskWriteExceptionDiagnostics?.count ?? 0,
      ].filter { $0.value > 0 }
      WatchLog.shared.note("problem.report", counts)
      keep(payload.jsonRepresentation(), named: "report")
    }
  }

  func didReceive(_ payloads: [MXMetricPayload]) {
    for payload in payloads { keep(payload.jsonRepresentation(), named: "day") }
  }

  private func keep(_ data: Data, named name: String) {
    let stamp = Int(Date().timeIntervalSince1970)
    try? data.write(to: WatchLog.folder.appending(path: "\(name)-\(stamp)-\(UUID().uuidString.prefix(4)).json"))
  }
}
