import AVFoundation
import CoreHaptics
import ExpoModulesCore

/**
 * Plays a trip cue (docs/design/feedback): its haptic and its sound from one Core Haptics pattern,
 * so the buzz and the sound start on the same audio frame. Where the phone has no Taptic Engine
 * (the simulator, an iPod) or haptics are off, the sound plays alone.
 */
public class FeedbackModule: Module {
  private let player = CuePlayer()

  public func definition() -> ModuleDefinition {
    Name("Feedback")

    Function("prepare") { self.player.prepare() }
    Function("play") { (cue: String, sound: Bool, haptics: Bool) in
      self.player.play(cue, sound: sound, haptics: haptics)
    }
  }
}

final class CuePlayer {
  private let queue = DispatchQueue(label: "app.twcommute.feedback")
  private let canBuzz = CHHapticEngine.capabilitiesForHardware().supportsHaptics
  private var engine: CHHapticEngine?
  private var audio: [String: CHHapticAudioResourceID] = [:]
  private var ahap: [String: [String: Any]] = [:]
  private var players: [String: AVAudioPlayer] = [:]

  /// The cues' files, in the pod's resource bundle (copied into the app bundle).
  private lazy var assets: Bundle? = {
    for host in [Bundle.main, Bundle(for: CuePlayer.self)] {
      if let url = host.url(forResource: "FeedbackAssets", withExtension: "bundle"), let b = Bundle(url: url) {
        return b
      }
    }
    return nil
  }()

  func prepare() {
    queue.async {
      if self.canBuzz { _ = self.startedEngine() }
    }
  }

  func play(_ cue: String, sound: Bool, haptics: Bool) {
    queue.async {
      if sound { self.followRingerSwitch() }
      if haptics, self.canBuzz, let engine = self.startedEngine(), let pattern = self.pattern(cue, sound: sound, engine: engine) {
        do {
          try engine.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
          return
        } catch {
          NSLog("[Feedback] %@: %@", cue, error.localizedDescription)
        }
      }
      if sound { self.playSound(cue) }
    }
  }

  /// Mix with the rider's music and stay quiet when the ringer switch is off, unless another
  /// feature (voice input) has set the session up for itself.
  private func followRingerSwitch() {
    let session = AVAudioSession.sharedInstance()
    guard session.category == .soloAmbient else { return }
    try? session.setCategory(.ambient, options: [.mixWithOthers])
  }

  private func startedEngine() -> CHHapticEngine? {
    if engine == nil {
      guard let e = try? CHHapticEngine(audioSession: .sharedInstance()) else { return nil }
      e.playsHapticsOnly = false
      e.isAutoShutdownEnabled = true
      e.resetHandler = { [weak self] in
        self?.queue.async {
          self?.audio = [:]
          try? self?.engine?.start()
        }
      }
      engine = e
    }
    do {
      try engine?.start()
    } catch {
      NSLog("[Feedback] engine: %@", error.localizedDescription)
      return nil
    }
    return engine
  }

  private func load(_ cue: String) -> [String: Any]? {
    if let a = ahap[cue] { return a }
    guard let url = assets?.url(forResource: cue, withExtension: "ahap"),
      let data = try? Data(contentsOf: url),
      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    ahap[cue] = json
    return json
  }

  private func audioResource(_ cue: String, engine: CHHapticEngine) -> CHHapticAudioResourceID? {
    if let id = audio[cue] { return id }
    guard let url = assets?.url(forResource: cue, withExtension: "caf"),
      let id = try? engine.registerAudioResource(url, options: [:])
    else { return nil }
    audio[cue] = id
    return id
  }

  /// The AHAP file as a pattern, its sound registered with the engine (or left out when sound is off).
  private func pattern(_ cue: String, sound: Bool, engine: CHHapticEngine) -> CHHapticPattern? {
    guard let items = load(cue)?["Pattern"] as? [[String: Any]] else { return nil }
    var events: [CHHapticEvent] = []
    var curves: [CHHapticParameterCurve] = []
    for item in items {
      if let e = item["Event"] as? [String: Any] {
        let time = e["Time"] as? Double ?? 0
        let params = (e["EventParameters"] as? [[String: Any]] ?? []).compactMap { p -> CHHapticEventParameter? in
          guard let id = p["ParameterID"] as? String, let v = p["ParameterValue"] as? Double else { return nil }
          return CHHapticEventParameter(parameterID: CHHapticEvent.ParameterID(rawValue: id), value: Float(v))
        }
        switch e["EventType"] as? String {
        case "HapticTransient":
          events.append(CHHapticEvent(eventType: .hapticTransient, parameters: params, relativeTime: time))
        case "HapticContinuous":
          events.append(
            CHHapticEvent(
              eventType: .hapticContinuous, parameters: params, relativeTime: time,
              duration: e["EventDuration"] as? Double ?? 0.1))
        case "AudioCustom":
          guard sound, let id = audioResource(cue, engine: engine) else { continue }
          events.append(CHHapticEvent(audioResourceID: id, parameters: params, relativeTime: time))
        default:
          continue
        }
      } else if let c = item["ParameterCurve"] as? [String: Any], let id = c["ParameterID"] as? String {
        let points = (c["ParameterCurveControlPoints"] as? [[String: Any]] ?? []).map {
          CHHapticParameterCurve.ControlPoint(
            relativeTime: $0["Time"] as? Double ?? 0, value: Float($0["ParameterValue"] as? Double ?? 0))
        }
        curves.append(
          CHHapticParameterCurve(
            parameterID: CHHapticDynamicParameter.ID(rawValue: id), controlPoints: points,
            relativeTime: c["Time"] as? Double ?? 0))
      }
    }
    return try? CHHapticPattern(events: events, parameterCurves: curves)
  }

  /// No Taptic Engine, or haptics off: the sound alone.
  private func playSound(_ cue: String) {
    if players[cue] == nil, let url = assets?.url(forResource: cue, withExtension: "caf") {
      players[cue] = try? AVAudioPlayer(contentsOf: url)
      players[cue]?.prepareToPlay()
    }
    guard let p = players[cue] else { return }
    p.currentTime = 0
    p.play()
  }
}
