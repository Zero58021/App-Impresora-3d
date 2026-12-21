package com.kobras1.monitor

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.io.File

class KobraServerService : Service() {
    companion object {
        const val CHANNEL_ID = "kobra_server_channel"
        const val ALERT_CHANNEL_ID = "kobra_printer_alerts"
        const val NOTIF_ID = 1001
        const val ALERT_NOTIF_ID = 1002
        const val ACTION_STOP_SERVER = "com.kobras1.monitor.ACTION_STOP_SERVER"
        const val SERVER_PORT = 3456

        @Volatile
        var currentInstance: KobraServerService? = null
            private set

        fun getLivePrimaryUrl(): String {
            return currentInstance?.httpServer?.getNetworkInfoJson()?.optString("primaryLanUrl")
                ?: "http://127.0.0.1:$SERVER_PORT"
        }
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    private lateinit var anycubicManager: AnycubicLanManager
    private lateinit var filamentStore: FilamentStore
    private lateinit var photoImporter: FilamentPhotoImporter
    private lateinit var flvRelay: FlvRelayManager
    private var httpServer: EmbeddedHttpServer? = null
    @Volatile
    private var lastNotifiedAlertId: String? = null

    override fun onCreate() {
        super.onCreate()
        currentInstance = this
        createNotificationChannel()
        acquireLocks()

        anycubicManager = AnycubicLanManager(File(filesDir, "config.json")) {
            httpServer?.broadcastState()
            syncPrinterAlertNotification()
        }
        filamentStore = FilamentStore(File(filesDir, "filaments.json")) {
            httpServer?.broadcastState()
        }
        photoImporter = FilamentPhotoImporter(File(filesDir, "ai_settings.json"))
        flvRelay = FlvRelayManager(anycubicManager)
        httpServer = EmbeddedHttpServer(
            context = applicationContext,
            port = SERVER_PORT,
            anycubicManager = anycubicManager,
            flvRelay = flvRelay,
            filamentStore = filamentStore,
            photoImporter = photoImporter
        )

        httpServer?.start()
        anycubicManager.start()

        val notif = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_SERVER) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification())
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        currentInstance = null
        httpServer?.stop()
        flvRelay.dispose()
        anycubicManager.dispose()
        releaseLocks()
        super.onDestroy()
    }

    private fun acquireLocks() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KobraS1Hub::ServerWakeLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {
        }

        try {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "KobraS1Hub::WifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        wakeLock = null

        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        }
        wifiLock = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Servidor Kobra S1 Hub",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Mantiene activo el monitor de la impresora 3D y el acceso desde el móvil"
            }
            nm.createNotificationChannel(channel)

            val alertChannel = NotificationChannel(
                ALERT_CHANNEL_ID,
                "Alertas y errores de impresora",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Avisos urgentes cuando la Kobra S1 o el ACE Pro muestran un error"
                enableVibration(true)
            }
            nm.createNotificationChannel(alertChannel)
        }
    }

    private fun syncPrinterAlertNotification() {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val alertId = anycubicManager.getCurrentAlertId()
            if (alertId == null) {
                if (lastNotifiedAlertId != null) {
                    lastNotifiedAlertId = null
                    nm.cancel(ALERT_NOTIF_ID)
                }
                return
            }
            if (alertId == lastNotifiedAlertId) return
            val state = anycubicManager.getStateJson()
            val alert = state.optJSONObject("alert") ?: return
            lastNotifiedAlertId = alertId

            val openIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPending = PendingIntent.getActivity(
                this,
                2,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val title = "⚠️ " + alert.optString("title", "Aviso de impresora")
            val hint = alert.optString("hint", "Revisa la pantalla de la impresora")

            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(this, ALERT_CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH)
            }

            val notif = builder
                .setContentTitle(title)
                .setContentText(hint)
                .setStyle(Notification.BigTextStyle().bigText(hint))
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setAutoCancel(true)
                .setContentIntent(openPending)
                .build()

            nm.notify(ALERT_NOTIF_ID, notif)
        } catch (_: Exception) {
        }
    }

    private fun buildNotification(): Notification {
        val urlText = httpServer?.getNetworkInfoJson()?.optString("primaryLanUrl")
            ?: "http://127.0.0.1:$SERVER_PORT"

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, KobraServerService::class.java).apply {
            action = ACTION_STOP_SERVER
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("Kobra S1 Hub activo")
            .setContentText("Móvil / PC: $urlText")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Detener",
                    stopPending
                ).build()
            )
            .build()
    }
}
