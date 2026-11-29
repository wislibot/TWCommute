// Video helpers for the feedback kit (macOS, no ffmpeg needed).
//
//   swift media.swift frames <video.mp4> <outdir>            every frame as BMP (f0000.bmp …) + times.txt
//   swift media.swift mux <video.mp4> <out.mp4> <a.wav@0.38> [b.wav@1.2 …]
//                                                             lays each sound on the clip at its time (s)
import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

func fail(_ s: String) -> Never {
  FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4 else { fail("usage: frames <video> <outdir> | mux <video> <out> <wav@seconds>…") }

func frames(_ video: String, _ outDir: String) async throws {
  let asset = AVURLAsset(url: URL(fileURLWithPath: video))
  guard let track = try await asset.loadTracks(withMediaType: .video).first else { fail("no video track") }
  let fps = try await track.load(.nominalFrameRate)
  let duration = try await asset.load(.duration).seconds
  let gen = AVAssetImageGenerator(asset: asset)
  gen.requestedTimeToleranceBefore = .zero
  gen.requestedTimeToleranceAfter = .zero
  gen.appliesPreferredTrackTransform = true
  try FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
  let n = Int((duration * Double(fps)).rounded(.down))
  var times = ""
  for i in 0..<n {
    // Middle of each frame, so rounding never lands on a neighbour.
    let t = CMTime(seconds: (Double(i) + 0.5) / Double(fps), preferredTimescale: 600)
    let (img, actual) = try await gen.image(at: t)
    let url = URL(fileURLWithPath: outDir).appendingPathComponent(String(format: "f%04d.bmp", i))
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.bmp.identifier as CFString, 1, nil) else {
      fail("cannot write \(url.path)")
    }
    CGImageDestinationAddImage(dest, img, nil)
    CGImageDestinationFinalize(dest)
    times += String(format: "%d %.4f\n", i, actual.seconds)
  }
  try times.write(toFile: outDir + "/times.txt", atomically: true, encoding: .utf8)
  print("\(n) frames at \(fps) fps, \(String(format: "%.2f", duration)) s")
}

func mux(_ video: String, _ out: String, _ sounds: [String]) async throws {
  let comp = AVMutableComposition()
  let src = AVURLAsset(url: URL(fileURLWithPath: video))
  let duration = try await src.load(.duration)
  guard let vsrc = try await src.loadTracks(withMediaType: .video).first,
    let vdst = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
  else { fail("no video track") }
  try vdst.insertTimeRange(CMTimeRange(start: .zero, duration: duration), of: vsrc, at: .zero)
  for s in sounds {
    let parts = s.split(separator: "@")
    guard parts.count == 2, let at = Double(parts[1]) else { fail("bad sound spec \(s)") }
    let a = AVURLAsset(url: URL(fileURLWithPath: String(parts[0])))
    guard let asrc = try await a.loadTracks(withMediaType: .audio).first,
      let adst = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { fail("no audio in \(parts[0])") }
    let start = CMTime(seconds: at, preferredTimescale: 48000)
    var len = try await a.load(.duration)
    if CMTimeAdd(start, len) > duration { len = CMTimeSubtract(duration, start) }
    if len.seconds > 0 {
      try adst.insertTimeRange(CMTimeRange(start: .zero, duration: len), of: asrc, at: start)
    }
  }
  try? FileManager.default.removeItem(atPath: out)
  guard let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality) else {
    fail("no export session")
  }
  try await ex.export(to: URL(fileURLWithPath: out), as: .mp4)
  print("wrote \(out)")
}

let sem = DispatchSemaphore(value: 0)
Task {
  do {
    switch args[1] {
    case "frames": try await frames(args[2], args[3])
    case "mux": try await mux(args[2], args[3], Array(args.dropFirst(4)))
    default: fail("unknown command \(args[1])")
    }
  } catch { fail("\(error)") }
  sem.signal()
}
sem.wait()
