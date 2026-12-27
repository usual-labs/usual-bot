import Darwin

/// What a process of this user takes, in MB, graphics included, which Electron's own numbers leave
/// out. 0 for one that's gone.
func footprint(_ pid: Int32) -> Int {
    var usage = rusage_info_v4()
    let status = withUnsafeMutablePointer(to: &usage) { pointer in
        pointer.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
    }
    return status == 0 ? Int(usage.ri_phys_footprint / 1_048_576) : 0
}
