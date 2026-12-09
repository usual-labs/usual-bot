#if os(iOS)
    import CoreLocation
    import Foundation

    /// Where the iPhone is, for a Bot's `mobile_location`, only while the app is open (When In Use).
    @MainActor
    final class PhoneLocation: NSObject, CLLocationManagerDelegate {
        private let manager = CLLocationManager()
        private var asking: CheckedContinuation<Void, Never>?
        private var finding: [CheckedContinuation<PhoneResult, Never>] = []
        private var timeout: Task<Void, Never>?

        override init() {
            super.init()
            manager.delegate = self
            manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        }

        var permission: PhonePermission {
            switch manager.authorizationStatus {
            case .authorizedWhenInUse, .authorizedAlways: .allowed
            case .notDetermined: .notAsked
            default: .denied
            }
        }

        /// iOS's question, answered when the delegate hears the choice.
        func ask() async {
            guard manager.authorizationStatus == .notDetermined, asking == nil else { return }
            await withCheckedContinuation { continuation in
                asking = continuation
                manager.requestWhenInUseAuthorization()
            }
        }

        /// One fix, or why there's none within 15 seconds.
        func current() async -> PhoneResult {
            guard permission == .allowed else {
                return .unavailable("Location isn't allowed for Usual Bot in the iPhone's Settings.")
            }
            return await withCheckedContinuation { continuation in
                finding.append(continuation)
                guard finding.count == 1 else { return }
                manager.requestLocation()
                timeout = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(15))
                    guard !Task.isCancelled else { return }
                    self?.finish(.unavailable("The iPhone couldn't find where it is just now. Try again outdoors."))
                }
            }
        }

        private func finish(_ result: PhoneResult) {
            timeout?.cancel()
            timeout = nil
            let waiting = finding
            finding = []
            for continuation in waiting { continuation.resume(returning: result) }
        }

        nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
            let decided = manager.authorizationStatus != .notDetermined
            MainActor.assumeIsolated {
                guard decided, let asking else { return }
                self.asking = nil
                asking.resume()
            }
        }

        nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
            guard let fix = locations.last else { return }
            let result = PhoneResult.succeeded([
                "latitude": .number(fix.coordinate.latitude), "longitude": .number(fix.coordinate.longitude),
                "accuracy_meters": .number(fix.horizontalAccuracy.rounded()),
                "timestamp": .string(PhoneTime.string(fix.timestamp)),
            ])
            MainActor.assumeIsolated { finish(result) }
        }

        nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
            let message = error.localizedDescription
            MainActor.assumeIsolated {
                finish(.unavailable("The iPhone couldn't find where it is: \(message)"))
            }
        }
    }
#endif
