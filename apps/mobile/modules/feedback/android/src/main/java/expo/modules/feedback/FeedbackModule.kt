package expo.modules.feedback

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * Plays a trip cue (docs/design/feedback): its sound from res/raw and its vibration from
 * assets/feedback.json, started together. Composition primitives where the phone has them,
 * the plain waveform otherwise. Follows the ringer: no sound on vibrate, nothing on silent.
 */
class FeedbackModule : Module() {
  private var player: CuePlayer? = null

  override fun definition() = ModuleDefinition {
    Name("Feedback")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { player = CuePlayer(it) }
    }
    OnDestroy {
      player?.release()
      player = null
    }

    Function("prepare") { player?.prepare() }
    Function("play") { cue: String, sound: Boolean, haptics: Boolean -> player?.play(cue, sound, haptics) }
  }
}

class CuePlayer(private val context: Context) {
  private val sounds: SoundPool =
    SoundPool.Builder()
      .setMaxStreams(3)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      .build()
  private val ids = HashMap<String, Int>()
  private val loaded = HashSet<Int>()
  private val waiting = HashSet<Int>()
  private val audio = context.getSystemService(AudioManager::class.java)
  private val vibrator: Vibrator? =
    if (Build.VERSION.SDK_INT >= 31) {
      context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      context.getSystemService(Vibrator::class.java)
    }
  private val patterns: JSONObject by lazy {
    try {
      JSONObject(context.assets.open("feedback.json").bufferedReader().use { it.readText() })
    } catch (_: Throwable) {
      JSONObject()
    }
  }

  init {
    sounds.setOnLoadCompleteListener { pool, id, status ->
      if (status != 0) return@setOnLoadCompleteListener
      synchronized(this) {
        loaded.add(id)
        if (waiting.remove(id)) pool.play(id, 1f, 1f, 1, 0, 1f)
      }
    }
  }

  fun prepare() {
    for (cue in patterns.keys()) soundId(cue)
  }

  fun release() = sounds.release()

  fun play(cue: String, sound: Boolean, haptics: Boolean) {
    val ringer = audio?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
    if (haptics && ringer != AudioManager.RINGER_MODE_SILENT) vibrate(cue)
    if (sound && ringer == AudioManager.RINGER_MODE_NORMAL) {
      val id = soundId(cue) ?: return
      synchronized(this) {
        if (id in loaded) sounds.play(id, 1f, 1f, 1, 0, 1f) else waiting.add(id)
      }
    }
  }

  private fun soundId(cue: String): Int? {
    ids[cue]?.let { return it }
    val res = context.resources.getIdentifier("fb_$cue", "raw", context.packageName)
    if (res == 0) return null
    return sounds.load(context, res, 1).also { ids[cue] = it }
  }

  private fun vibrate(cue: String) {
    val v = vibrator ?: return
    if (!v.hasVibrator()) return
    val spec = patterns.optJSONObject(cue) ?: return
    val effect = composition(spec, v) ?: waveform(spec, v) ?: return
    // A tap the rider just made is touch feedback; everything else tells them something: a notification.
    val touch = cue == "tapin" || cue == "bike_rent" || cue == "bike_return"
    if (Build.VERSION.SDK_INT >= 33) {
      val usage = if (touch) VibrationAttributes.USAGE_TOUCH else VibrationAttributes.USAGE_NOTIFICATION
      v.vibrate(effect, VibrationAttributes.createForUsage(usage))
    } else {
      val usage = if (touch) AudioAttributes.USAGE_ASSISTANCE_SONIFICATION else AudioAttributes.USAGE_NOTIFICATION
      @Suppress("DEPRECATION")
      v.vibrate(effect, AudioAttributes.Builder().setUsage(usage).build())
    }
  }

  private fun composition(spec: JSONObject, v: Vibrator): VibrationEffect? {
    if (Build.VERSION.SDK_INT < 31) return null
    val items = spec.optJSONArray("composition") ?: return null
    val prims = IntArray(items.length())
    for (i in 0 until items.length()) {
      prims[i] = PRIMITIVES[items.getJSONObject(i).getString("primitive")] ?: return null
    }
    if (!v.arePrimitivesSupported(*prims).all { it }) return null
    // Each primitive starts at its sound onset (atMs). The platform counts a delay from where the
    // previous primitive ends, and how long a primitive lasts differs from phone to phone.
    val lengths = v.getPrimitiveDurations(*prims)
    val c = VibrationEffect.startComposition()
    var end = 0
    for (i in 0 until items.length()) {
      val o = items.getJSONObject(i)
      val at = o.getInt("atMs")
      c.addPrimitive(prims[i], o.getDouble("scale").toFloat(), (at - end).coerceAtLeast(0))
      end = maxOf(at, end) + lengths[i]
    }
    return c.compose()
  }

  private fun waveform(spec: JSONObject, v: Vibrator): VibrationEffect? {
    val f = spec.optJSONObject("fallback") ?: return null
    val t = f.getJSONArray("timingsMs")
    val a = f.getJSONArray("amplitudes")
    val timings = LongArray(t.length()) { t.getLong(it) }
    return if (v.hasAmplitudeControl()) {
      VibrationEffect.createWaveform(timings, IntArray(a.length()) { a.getInt(it) }, -1)
    } else {
      VibrationEffect.createWaveform(timings, -1)
    }
  }

  companion object {
    private val PRIMITIVES: Map<String, Int> =
      if (Build.VERSION.SDK_INT >= 31) {
        mapOf(
          "CLICK" to VibrationEffect.Composition.PRIMITIVE_CLICK,
          "TICK" to VibrationEffect.Composition.PRIMITIVE_TICK,
          "THUD" to VibrationEffect.Composition.PRIMITIVE_THUD,
          "SLOW_RISE" to VibrationEffect.Composition.PRIMITIVE_SLOW_RISE,
          "QUICK_FALL" to VibrationEffect.Composition.PRIMITIVE_QUICK_FALL,
          "QUICK_RISE" to VibrationEffect.Composition.PRIMITIVE_QUICK_RISE,
        )
      } else {
        emptyMap()
      }
  }
}
