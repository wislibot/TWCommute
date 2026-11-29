package expo.modules.journeylive

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** One leg's share of the trip bar, in its mode's colour. */
class Segment : Record {
  @Field var weight: Double = 1.0
  @Field var color: String = "#1A73E8"
}

/** What the trip notification says right now. */
class Content : Record {
  @Field var title: String = ""
  @Field var text: String = ""
  /** A few characters for the status-bar chip ("3 min", "2 stops"). */
  @Field var chip: String? = null
  /** Share of the trip done, 0–1. */
  @Field var progress: Double = 0.0
  @Field var segments: List<Segment> = emptyList()
  /** Transfers, as shares of the trip, 0–1. */
  @Field var points: List<Double> = emptyList()
  @Field var color: String = "#1A73E8"
  @Field var url: String = "twcommute://journey"
  @Field var endLabel: String = "End"
}

/**
 * Live trip tracking on Android: a foreground service that keeps GPS fixes coming while the
 * screen is off, and shows the trip as an ongoing notification (a Live Update chip on Android 16).
 */
class JourneyLiveModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("JourneyLive")
    Events("onFix", "onAction")

    OnCreate { instance = this@JourneyLiveModule }
    OnDestroy { if (instance === this@JourneyLiveModule) instance = null }

    Function("start") { content: Content ->
      JourneyService.content = content
      ContextCompat.startForegroundService(context, Intent(context, JourneyService::class.java))
    }
    Function("update") { content: Content -> JourneyService.update(context, content) }
    Function("stop") { context.stopService(Intent(context, JourneyService::class.java)) }
    // With a cue, the app plays the moment's own sound and vibration, so the notification stays quiet.
    Function("alert") { title: String, text: String, cue: String? -> JourneyService.alert(context, title, text, cue != null) }
    Function("isRunning") { JourneyService.running }
    // Whether the system shows the trip as a Live Update (Android 16 QPR1 and later, user allows it).
    Function("canPostPromoted") {
      if (Build.VERSION.SDK_INT < 36) return@Function false
      val nm = context.getSystemService(NotificationManager::class.java)
      try { nm.canPostPromotedNotifications() } catch (_: Throwable) { false }
    }
    Function("openPromotedSettings") {
      // Settings.ACTION_MANAGE_APP_PROMOTED_NOTIFICATIONS is API 36.1; the app compiles against 36.
      val promoted = Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS")
      val fallback = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
      for (i in listOf(promoted, fallback)) {
        i.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
          context.startActivity(i)
          break
        } catch (_: Throwable) {}
      }
    }
  }

  companion object {
    @Volatile var instance: JourneyLiveModule? = null
    fun emit(name: String, payload: Map<String, Any?>) {
      instance?.sendEvent(name, payload)
    }
  }
}
