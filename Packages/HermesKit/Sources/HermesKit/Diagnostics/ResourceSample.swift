import Darwin
import Foundation

/// What the process uses: CPU since the last sample, memory, threads, and the device's heat and
/// Low Power Mode. Each read is a system call or two, cheap enough for once a minute and each stall.
struct ResourceSample: Sendable {
    /// User and system CPU time since launch.
    var cpu: Duration
    var at: ContinuousClock.Instant
    /// The footprint Jetsam and Activity Monitor count (`phys_footprint`), in bytes.
    var footprint: UInt64
    var threads: Int

    static func now() -> ResourceSample {
        ResourceSample(cpu: cpuTime(), at: .now, footprint: footprint(), threads: threadCount())
    }

    /// `cpu_pct=…` (of one core, so over 100 on several) since `earlier`, then memory, threads,
    /// heat and Low Power Mode.
    func fields(since earlier: ResourceSample?) -> String {
        var parts: [String] = []
        if let earlier, at > earlier.at {
            let share = (cpu - earlier.cpu) / (at - earlier.at) * 100
            parts.append("cpu_pct=" + String(format: "%.1f", max(0, share)))
        }
        parts.append("mem_mb=" + String(format: "%.1f", Double(footprint) / 1_048_576))
        parts.append("threads=\(threads)")
        parts.append("thermal=\(Self.thermal)")
        parts.append("low_power=\(ProcessInfo.processInfo.isLowPowerModeEnabled)")
        return parts.joined(separator: " ")
    }

    static var thermal: String {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: "nominal"
        case .fair: "fair"
        case .serious: "serious"
        case .critical: "critical"
        @unknown default: "unknown"
        }
    }

    private static func cpuTime() -> Duration {
        var usage = rusage()
        guard getrusage(RUSAGE_SELF, &usage) == 0 else { return .zero }
        func duration(_ time: timeval) -> Duration {
            .seconds(Int64(time.tv_sec)) + .microseconds(Int64(time.tv_usec))
        }
        return duration(usage.ru_utime) + duration(usage.ru_stime)
    }

    private static func footprint() -> UInt64 {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) { pointer in
            pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return result == KERN_SUCCESS ? info.phys_footprint : 0
    }

    private static func threadCount() -> Int {
        var threads: thread_act_array_t?
        var count: mach_msg_type_number_t = 0
        guard task_threads(mach_task_self_, &threads, &count) == KERN_SUCCESS, let threads else { return 0 }
        for index in 0..<Int(count) { mach_port_deallocate(mach_task_self_, threads[index]) }
        vm_deallocate(
            mach_task_self_, vm_address_t(UInt(bitPattern: threads)),
            vm_size_t(Int(count) * MemoryLayout<thread_t>.stride))
        return Int(count)
    }

    /// When the process started, for a launch's time before `Trace` was first touched; `nil` if
    /// the system won't say.
    static func processStart() -> Date? {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&name, 4, &info, &size, nil, 0) == 0 else { return nil }
        let started = info.kp_proc.p_un.__p_starttime
        return Date(timeIntervalSince1970: Double(started.tv_sec) + Double(started.tv_usec) / 1_000_000)
    }
}
