package expo.modules.journeylive

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/** Keeps GPS running for a trip in progress and owns its notification. */
class JourneyService : Service() {
  private var fused: FusedLocationProviderClient? = null

  private val callback = object : LocationCallback() {
    override fun onLocationResult(result: LocationResult) {
      for (l in result.locations) {
        JourneyLiveModule.emit(
          "onFix",
          mapOf(
            "lat" to l.latitude,
            "lon" to l.longitude,
            "accuracy" to l.accuracy.toDouble(),
            "speed" to if (l.hasSpeed()) l.speed.toDouble() else null,
            "time" to l.time.toDouble(),
          ),
        )
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_END) {
      JourneyLiveModule.emit("onAction", mapOf("action" to "end"))
      stopSelf()
      return START_NOT_STICKY
    }
    channels(this)
    ServiceCompat.startForeground(
      this,
      NOTIFICATION_ID,
      build(this, content),
      if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0,
    )
    if (fused == null) startLocation()
    running = true
    // Not restarted by the system after the app is killed: the trip is the app's, not the service's.
    return START_NOT_STICKY
  }

  @SuppressLint("MissingPermission")
  private fun startLocation() {
    val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
      PackageManager.PERMISSION_GRANTED
    if (!granted) return
    val client = LocationServices.getFusedLocationProviderClient(this)
    val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000)
      .setMinUpdateDistanceMeters(3f)
      .setWaitForAccurateLocation(false)
      .build()
    client.requestLocationUpdates(request, callback, Looper.getMainLooper())
    fused = client
  }

  override fun onDestroy() {
    fused?.removeLocationUpdates(callback)
    fused = null
    running = false
    NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID)
    super.onDestroy()
  }

  companion object {
    const val NOTIFICATION_ID = 4210
    const val ALERT_ID = 4211
    const val CHANNEL = "journey"
    const val ALERT_CHANNEL = "journey-alerts"
    /** Heads-up without a sound of its own: the app plays the moment's cue (feedback module) itself. */
    const val CUE_CHANNEL = "journey-cues"
    const val ACTION_END = "expo.modules.journeylive.END"
    /** Bar resolution: segments and points are placed on 0..TOTAL. */
    private const val TOTAL = 1000

    @Volatile var content = Content()
    @Volatile var running = false

    fun update(context: Context, c: Content) {
      content = c
      if (running) post(context, NOTIFICATION_ID, build(context, c))
    }

    /**
     * A heads-up notification for what must not be missed: "Get off at the next stop". `quiet` when
     * the app plays the moment's own sound and vibration, so the phone does not buzz twice.
     */
    fun alert(context: Context, title: String, text: String, quiet: Boolean = false) {
      channels(context)
      val n = NotificationCompat.Builder(context, if (quiet) CUE_CHANNEL else ALERT_CHANNEL)
        .setSmallIcon(R.drawable.journey_live_icon)
        .setContentTitle(title)
        .setContentText(text)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .apply { if (!quiet) setVibrate(longArrayOf(0, 400, 200, 400)) }
        .setAutoCancel(true)
        .setTimeoutAfter(120_000)
        // Its own group: Android would otherwise bundle it with the trip into one ongoing summary.
        .setGroup(ALERT_CHANNEL)
        .setContentIntent(openIntent(context, content.url))
        .build()
      post(context, ALERT_ID, n)
    }

    private fun post(context: Context, id: Int, n: android.app.Notification) {
      val allowed = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED
      if (allowed) NotificationManagerCompat.from(context).notify(id, n)
    }

    private fun channels(context: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val nm = context.getSystemService(NotificationManager::class.java)
      // Updated every few seconds, so silent. Not IMPORTANCE_MIN: that cannot be a Live Update.
      val trip = NotificationChannel(CHANNEL, "Trip in progress", NotificationManager.IMPORTANCE_DEFAULT).apply {
        setSound(null, null)
        enableVibration(false)
        setShowBadge(false)
      }
      val alerts = NotificationChannel(ALERT_CHANNEL, "Get-off alerts", NotificationManager.IMPORTANCE_HIGH).apply {
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 400, 200, 400)
      }
      val cues = NotificationChannel(CUE_CHANNEL, "Trip moments", NotificationManager.IMPORTANCE_HIGH).apply {
        setSound(null, null)
        enableVibration(false)
      }
      nm.createNotificationChannels(listOf(trip, alerts, cues))
    }

    private fun color(hex: String, fallback: Int = Color.rgb(26, 115, 232)): Int =
      try { Color.parseColor(hex) } catch (_: IllegalArgumentException) { fallback }

    private fun openIntent(context: Context, url: String): PendingIntent {
      val open = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
      return PendingIntent.getActivity(
        context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }

    fun build(context: Context, c: Content): android.app.Notification {
      val end = PendingIntent.getService(
        context, 1,
        Intent(context, JourneyService::class.java).setAction(ACTION_END),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      // One segment per leg, sized by distance and coloured by mode; whole numbers adding up to TOTAL.
      val weights = c.segments.map { it.weight.coerceAtLeast(0.0) }
      val sum = weights.sum().takeIf { it > 0 } ?: 1.0
      var used = 0
      val segments = c.segments.mapIndexed { i, s ->
        val len = if (i == c.segments.lastIndex) TOTAL - used else (weights[i] / sum * TOTAL).toInt().coerceAtLeast(1)
        used += len
        NotificationCompat.ProgressStyle.Segment(len.coerceAtLeast(1)).setColor(color(s.color))
      }
      val style = NotificationCompat.ProgressStyle()
        .setStyledByProgress(true)
        .setProgress((c.progress.coerceIn(0.0, 1.0) * TOTAL).toInt())
        .setProgressTrackerIcon(IconCompat.createWithResource(context, R.drawable.journey_live_icon))
      if (segments.isNotEmpty()) style.setProgressSegments(segments)
      val points = c.points.map { (it.coerceIn(0.0, 1.0) * TOTAL).toInt() }.filter { it in 1 until TOTAL }
      if (points.isNotEmpty()) style.setProgressPoints(points.map { NotificationCompat.ProgressStyle.Point(it).setColor(Color.WHITE) })

      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.journey_live_icon)
        .setContentTitle(c.title)
        .setContentText(c.text)
        .setStyle(style)
        .setColor(color(c.color))
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setShowWhen(false)
        .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setContentIntent(openIntent(context, c.url))
        .addAction(0, c.endLabel, end)
        .setRequestPromotedOngoing(true)
        .apply { c.chip?.takeIf { it.isNotBlank() }?.let { setShortCriticalText(it) } }
        .build()
    }
  }
}
