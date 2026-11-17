import CoreLocation
import ExpoModulesCore
import UserNotifications

/**
 * Live trip tracking on iOS: GPS that keeps running with the screen off (the blue location pill
 * shows it), with only "While Using" permission because the rider starts it in the app. The
 * lock-screen view is a Live Activity, started from JavaScript with expo-widgets.
 */
public class JourneyLiveModule: Module {
  private var tracker: Tracker?

  public func definition() -> ModuleDefinition {
    Name("JourneyLive")
    Events("onFix", "onAction")

    Function("start") { (_: [String: Any]) in
      DispatchQueue.main.async {
        if self.tracker == nil {
          self.tracker = Tracker { [weak self] fix in self?.sendEvent("onFix", fix) }
        }
        self.tracker?.start()
      }
    }
    // The Live Activity carries the words on iOS.
    Function("update") { (_: [String: Any]) in }
    Function("stop") {
      DispatchQueue.main.async {
        self.tracker?.stop()
        self.tracker = nil
      }
    }
    Function("isRunning") { self.tracker != nil }
    Function("canPostPromoted") { false }
    Function("openPromotedSettings") {}

    AsyncFunction("requestAlerts") { (promise: Promise) in
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
        promise.resolve(granted)
      }
    }
    // "Get off at the next stop", on the lock screen when the phone is in a pocket.
    Function("alert") { (title: String, text: String) in
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = text
      content.sound = .default
      let request = UNNotificationRequest(identifier: "journey-alert", content: content, trigger: nil)
      UNUserNotificationCenter.current().add(request)
    }
  }
}

final class Tracker: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private let onFix: ([String: Any?]) -> Void

  init(onFix: @escaping ([String: Any?]) -> Void) {
    self.onFix = onFix
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
    manager.distanceFilter = 3
    manager.activityType = .otherNavigation
    manager.pausesLocationUpdatesAutomatically = false
    // Setting this without the "location" background mode in Info.plist crashes, so check first.
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
    if modes.contains("location") {
      manager.allowsBackgroundLocationUpdates = true
      manager.showsBackgroundLocationIndicator = true
    }
  }

  func start() { manager.startUpdatingLocation() }
  func stop() { manager.stopUpdatingLocation() }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    for l in locations where l.horizontalAccuracy >= 0 {
      onFix([
        "lat": l.coordinate.latitude,
        "lon": l.coordinate.longitude,
        "accuracy": l.horizontalAccuracy,
        "speed": l.speed >= 0 ? l.speed : nil,
        "time": l.timestamp.timeIntervalSince1970 * 1000,
      ])
    }
  }
}
