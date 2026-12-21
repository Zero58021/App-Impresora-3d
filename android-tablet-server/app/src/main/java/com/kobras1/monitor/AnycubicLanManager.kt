package com.kobras1.monitor

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

class AnycubicLanManager(
    private val configFile: File,
    private val onStateChanged: () -> Unit
) {
    private val nonceChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    private val random = SecureRandom()
    private val stateLock = Any()
    private val scheduler: ScheduledExecutorService = Executors.newScheduledThreadPool(3)
    private val pendingAcks = ConcurrentHashMap<String, ScheduledFuture<*>>()

    @Volatile
    var printerIp: String = loadPrinterIp()
        private set

    @Volatile
    private var disposed = false

    @Volatile
    private var mqttClient: MiniMqttClient? = null
    private var modelId = "20025"
    private var deviceId: String? = null
    private var heartbeatFuture: ScheduledFuture<*>? = null
    private var reconnectFuture: ScheduledFuture<*>? = null
    private var reconnectAttempts = 0

    private var connected = false
    private var lastUpdated = System.currentTimeMillis()
    private var printerName = "Anycubic Kobra S1"
    private var model = "Anycubic Kobra S1"
    private var firmwareVersion = ""
    private var status = "offline"
    private var rawState = ""

    private var filename = ""
    private var displayName = ""
    private var progress = 0
    private var remainTimeMin = 0
    private var printTimeMin = 0
    private var currLayer = 0
    private var totalLayers = 0
    private var suppliesUsageMm = 0
    private var taskId = "-1"
    private var paused = false
    private var layerHeight: Double? = null
    private var filamentType = ""
    private var sizeX: Double? = null
    private var sizeY: Double? = null
    private var sizeZ: Double? = null
    private var thumbnailDataUrl: String? = null

    private var nozzleCurr = 0.0
    private var nozzleTarget = 0.0
    private var bedCurr = 0.0
    private var bedTarget = 0.0
    private var chamberCurr = 0.0
    private var chamberTarget = 0.0

    private var partFanPct = 0
    private var auxFanPct = 0
    private var boxFanPct = 0
    private var speedMode = 2
    private var lightOn: Boolean? = null
    private var videoReady = false
    private var errorMsg: String? = null
    private var activeAlert: JSONObject? = loadAlert()
    private var acePro: JSONObject? = null
    private var lastUserPauseStopMs = 0L
    private var jobPrepStartMs = 0L

    private val alertFile: File
        get() = File(configFile.parentFile, "active_alert.json")

    private fun loadAlert(): JSONObject? {
        try {
            if (alertFile.exists()) {
                val obj = JSONObject(alertFile.readText(Charsets.UTF_8))
                if (obj.optString("title", "").isNotEmpty()) return obj
            }
        } catch (_: Exception) {
        }
        return null
    }

    private fun saveAlert(alert: JSONObject?) {
        try {
            if (alert == null) {
                if (alertFile.exists()) alertFile.delete()
            } else {
                alertFile.writeText(alert.toString(2) + "\n", Charsets.UTF_8)
            }
        } catch (_: Exception) {
        }
    }

    fun getCurrentAlertId(): String? {
        synchronized(stateLock) {
            return activeAlert?.optString("id", "")?.ifEmpty { null }
        }
    }

    fun dismissAlert() {
        synchronized(stateLock) {
            activeAlert = null
            saveAlert(null)
            lastUpdated = System.currentTimeMillis()
        }
        onStateChanged()
    }

    private fun parseFilenameDurationMin(name: String): Int {
        if (name.isEmpty()) return 0
        val regex = Regex("_(?:(\\d+)h)?(?:(\\d+)m)?(?:(\\d+)s)?(?=_plate|\\.(?:gcode|3mf)|$)", RegexOption.IGNORE_CASE)
        var foundMin = 0
        for (m in regex.findAll(name)) {
            val hStr = m.groupValues[1]
            val mStr = m.groupValues[2]
            val sStr = m.groupValues[3]
            if (hStr.isEmpty() && mStr.isEmpty() && sStr.isEmpty()) continue
            val totalSec = (hStr.toIntOrNull() ?: 0) * 3600 +
                (mStr.toIntOrNull() ?: 0) * 60 +
                (sStr.toIntOrNull() ?: 0)
            if (totalSec > 0) {
                foundMin = totalSec / 60
            }
        }
        return foundMin
    }

    private fun loadPrinterIp(): String {
        try {
            if (configFile.exists()) {
                val obj = JSONObject(configFile.readText(Charsets.UTF_8))
                val ip = obj.optString("printerIp", "").trim()
                if (ip.isNotEmpty()) return ip
            }
        } catch (_: Exception) {
        }
        return "192.168.10.66"
    }

    private fun savePrinterIp(ip: String) {
        try {
            val obj = if (configFile.exists()) {
                try {
                    JSONObject(configFile.readText(Charsets.UTF_8))
                } catch (_: Exception) {
                    JSONObject()
                }
            } else {
                JSONObject()
            }
            obj.put("printerIp", ip)
            obj.put("port", 3456)
            configFile.writeText(obj.toString(2) + "\n", Charsets.UTF_8)
        } catch (_: Exception) {
        }
    }

    fun getStateJson(): JSONObject {
        synchronized(stateLock) {
            val now = System.currentTimeMillis()
            val nameForDur = displayName.ifEmpty { filename }
            val slicerTotalMin = parseFilenameDurationMin(nameForDur)
            val prepElapsedMin = if (currLayer == 0 && printTimeMin == 0 &&
                status in setOf("heating", "leveling") && jobPrepStartMs > 0L
            ) {
                ((now - jobPrepStartMs) / 60000L).toInt().coerceAtLeast(0)
            } else {
                0
            }
            val screenTotalMin = if (slicerTotalMin > 0) {
                maxOf(slicerTotalMin, printTimeMin + remainTimeMin)
            } else {
                printTimeMin + remainTimeMin
            }
            val screenRemainMin = if (slicerTotalMin > 0) {
                if (currLayer == 0 && printTimeMin == 0) {
                    maxOf(remainTimeMin, (slicerTotalMin - prepElapsedMin).coerceAtLeast(0))
                } else {
                    maxOf(remainTimeMin, (slicerTotalMin - printTimeMin).coerceAtLeast(0))
                }
            } else {
                remainTimeMin
            }

            val job = JSONObject().apply {
                put("filename", filename)
                put("displayName", displayName)
                put("progress", progress)
                put("remainTimeMin", remainTimeMin)
                put("slicerTotalMin", slicerTotalMin)
                put("screenTotalMin", screenTotalMin)
                put("screenRemainMin", screenRemainMin)
                put("prepElapsedMin", prepElapsedMin)
                put("printTimeMin", printTimeMin)
                put("currLayer", currLayer)
                put("totalLayers", totalLayers)
                put("suppliesUsageMm", suppliesUsageMm)
                put("taskId", taskId)
                put("paused", paused)
                put("layerHeight", layerHeight ?: JSONObject.NULL)
                put("filamentType", filamentType)
                if (sizeX != null && sizeY != null && sizeZ != null) {
                    put("modelSize", JSONObject().apply {
                        put("x", sizeX)
                        put("y", sizeY)
                        put("z", sizeZ)
                    })
                } else {
                    put("modelSize", JSONObject.NULL)
                }
                put("thumbnailDataUrl", thumbnailDataUrl ?: JSONObject.NULL)
            }

            val temps = JSONObject().apply {
                put("nozzleCurr", nozzleCurr)
                put("nozzleTarget", nozzleTarget)
                put("bedCurr", bedCurr)
                put("bedTarget", bedTarget)
                put("chamberCurr", chamberCurr)
                put("chamberTarget", chamberTarget)
            }

            val fans = JSONObject().apply {
                put("partFanPct", partFanPct)
                put("auxFanPct", auxFanPct)
                put("boxFanPct", boxFanPct)
            }

            return JSONObject().apply {
                put("connected", connected)
                put("lastUpdated", lastUpdated)
                put("printerIp", printerIp)
                put("printerName", printerName)
                put("model", model)
                put("firmwareVersion", firmwareVersion)
                put("status", status)
                put("rawState", rawState)
                put("job", job)
                put("temps", temps)
                put("fans", fans)
                put("speedMode", speedMode)
                put("lightOn", lightOn ?: JSONObject.NULL)
                put("videoReady", videoReady)
                put("errorMsg", errorMsg ?: JSONObject.NULL)
                put("alert", activeAlert ?: JSONObject.NULL)
                put("acePro", acePro ?: JSONObject.NULL)
            }
        }
    }

    fun start() {
        scheduler.execute { connectLoopStep() }
    }

    private fun md5Hex(input: String): String {
        val digest = MessageDigest.getInstance("MD5").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun makeNonce(len: Int = 6): String {
        val sb = StringBuilder(len)
        repeat(len) {
            sb.append(nonceChars[random.nextInt(nonceChars.length)])
        }
        return sb.toString()
    }

    private fun httpRequest(urlStr: String, method: String = "GET", timeoutMs: Int = 5000): String {
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = timeoutMs
        conn.readTimeout = timeoutMs
        if (method == "POST") {
            conn.doOutput = true
            conn.outputStream.use { }
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code en $urlStr")
            }
            return body
        } finally {
            conn.disconnect()
        }
    }

    private fun connectLoopStep() {
        if (disposed) return
        clearTimers()

        try {
            val currentIp = printerIp
            val info = JSONObject(httpRequest("http://$currentIp:18910/info"))
            val ctrlType = info.optString("ctrlType", "")
            require(ctrlType == "lan") { "La impresora no está en Modo LAN ($ctrlType)" }

            val token = info.optString("token", "")
            val ctrlInfoUrl = info.optString("ctrlInfoUrl", "")
            require(token.length >= 32 && ctrlInfoUrl.isNotEmpty()) { "Respuesta /info incompleta" }

            val ts = System.currentTimeMillis()
            val nonce = makeNonce(6)
            val keyed = md5Hex(token.substring(0, 16))
            val sign = md5Hex("$keyed$ts$nonce")
            val did = URLEncoder.encode(info.optString("usn", ""), "UTF-8")
            val ctrlUrl = "$ctrlInfoUrl?ts=$ts&nonce=$nonce&sign=$sign&did=$did"

            val ctrlJson = JSONObject(httpRequest(ctrlUrl, method = "POST"))
            if (ctrlJson.optInt("code", -1) != 200) {
                throw IllegalStateException("Handshake /ctrl rechazado: ${ctrlJson.optString("msg")}")
            }
            val ctrlData = ctrlJson.getJSONObject("data")
            val encInfoB64 = ctrlData.getString("info")
            val ivStr = ctrlData.getString("token").substring(0, 16)
            val keyBytes = token.substring(16, 32).toByteArray(Charsets.UTF_8)
            val ivBytes = ivStr.toByteArray(Charsets.UTF_8)

            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), IvParameterSpec(ivBytes))
            val plain = String(cipher.doFinal(Base64.decode(encInfoB64, Base64.DEFAULT)), Charsets.UTF_8)
            val creds = JSONObject(plain)

            val mId = info.optString("modelId", creds.optString("modeId", "20025")).ifEmpty { "20025" }
            val dId = creds.getString("deviceId")
            val brokerUrl = creds.optString("broker", "mqtts://$currentIp:9883")
            var mqttHost = currentIp
            var mqttPort = 9883
            try {
                val u = URL(brokerUrl.replace("mqtts://", "https://"))
                if (u.host.isNotEmpty()) mqttHost = u.host
                if (u.port > 0) mqttPort = u.port
            } catch (_: Exception) {
            }

            synchronized(stateLock) {
                modelId = mId
                deviceId = dId
                printerName = info.optString("deviceName", creds.optString("modelName", "Anycubic Kobra S1"))
                model = info.optString("modelName", creds.optString("modelName", "Anycubic Kobra S1"))
                errorMsg = null
            }

            val sslContext = PemTlsHelper.buildSslContext(
                creds.getString("devicecrt"),
                creds.getString("devicepk")
            )

            val client = MiniMqttClient(
                host = mqttHost,
                port = mqttPort,
                sslContext = sslContext,
                clientId = "kobra_tab_${UUID.randomUUID().toString().take(8)}",
                username = creds.getString("username"),
                password = creds.getString("password"),
                onMessage = { topic, payload -> handleMqttMessage(topic, payload) },
                onDisconnect = { err ->
                    if (mqttClient == null || disposed) return@MiniMqttClient
                    handleDisconnect(err)
                }
            )
            mqttClient = client

            // Connect on current background thread and subscribe right after handshake
            scheduler.schedule({
                if (mqttClient === client && !disposed) {
                    onMqttConnected(client)
                }
            }, 350, TimeUnit.MILLISECONDS)

            client.connectAndLoop()
        } catch (e: Exception) {
            handleDisconnect(e.message ?: "No se pudo conectar con la impresora")
        }
    }

    private fun onMqttConnected(client: MiniMqttClient) {
        try {
            reconnectAttempts = 0
            synchronized(stateLock) {
                connected = true
                errorMsg = null
                if (status == "offline") status = "idle"
                lastUpdated = System.currentTimeMillis()
            }
            onStateChanged()

            val dId = deviceId ?: return
            client.subscribe("anycubic/anycubicCloud/v1/printer/#")
            queryAll()
            startVideoCapture()

            heartbeatFuture?.cancel(false)
            heartbeatFuture = scheduler.scheduleAtFixedRate({
                if (connected) {
                    publishWeb("info", "query", null)
                    publishWeb("tempature", "query", null)
                    publishSlicer("multiColorBox", "getInfo", null)
                }
            }, 10, 10, TimeUnit.SECONDS)
        } catch (e: Exception) {
            handleDisconnect(e.message)
        }
    }

    private fun handleDisconnect(reason: String?) {
        clearTimers()
        val old = mqttClient
        mqttClient = null
        try {
            old?.close()
        } catch (_: Exception) {
        }

        synchronized(stateLock) {
            connected = false
            status = "offline"
            videoReady = false
            if (!reason.isNullOrBlank()) errorMsg = reason
            lastUpdated = System.currentTimeMillis()
        }
        onStateChanged()
        scheduleReconnect()
    }

    private fun scheduleReconnect() {
        if (disposed || reconnectFuture != null) return
        val delays = longArrayOf(3, 6, 12)
        val delaySec = delays[minOf(reconnectAttempts, delays.size - 1)]
        reconnectAttempts += 1
        reconnectFuture = scheduler.schedule({
            reconnectFuture = null
            connectLoopStep()
        }, delaySec, TimeUnit.SECONDS)
    }

    private fun clearTimers() {
        heartbeatFuture?.cancel(false)
        heartbeatFuture = null
        reconnectFuture?.cancel(false)
        reconnectFuture = null
        for (f in pendingAcks.values) {
            f.cancel(false)
        }
        pendingAcks.clear()
    }

    fun queryAll() {
        for (tp in listOf("info", "tempature", "status", "print", "light")) {
            publishWeb(tp, "query", null)
        }
        publishSlicer("multiColorBox", "getInfo", null)
    }

    private fun publishEnvelope(prefix: String, type: String, action: String, data: Any?, customMsgId: String? = null): String? {
        val client = mqttClient ?: return null
        val dId = deviceId ?: return null
        if (!connected) return null

        val msgid = customMsgId ?: UUID.randomUUID().toString()
        val topic = "anycubic/anycubicCloud/v1/$prefix/$modelId/$dId/$type"
        val envelope = JSONObject().apply {
            put("type", type)
            put("action", action)
            put("timestamp", System.currentTimeMillis())
            put("msgid", msgid)
            put("data", data ?: JSONObject.NULL)
        }
        try {
            client.publish(topic, envelope.toString())
            return msgid
        } catch (_: Exception) {
            return null
        }
    }

    fun publishWeb(type: String, action: String, data: Any? = null, customMsgId: String? = null): String? =
        publishEnvelope("web/printer", type, action, data, customMsgId)

    fun publishSlicer(type: String, action: String, data: Any? = null, customMsgId: String? = null): String? =
        publishEnvelope("slicer/printer", type, action, data, customMsgId)

    fun startVideoCapture() {
        publishSlicer("video", "startCapture", null)
    }

    fun controlPrint(action: String) {
        require(action in setOf("pause", "resume", "stop")) { "Acción no válida: $action" }
        require(connected) { "La impresora no está conectada" }

        if (action == "pause" || action == "stop") {
            lastUserPauseStopMs = System.currentTimeMillis()
        }

        val msgid = UUID.randomUUID().toString()
        val data = JSONObject().put("taskid", taskId.ifEmpty { "-1" })
        publishSlicer("print", action, data, msgid)

        val fallback = scheduler.schedule({
            if (pendingAcks.remove(msgid) != null) {
                publishWeb("print", action, data, msgid)
            }
        }, 1200, TimeUnit.MILLISECONDS)
        pendingAcks[msgid] = fallback

        scheduler.schedule({
            if (connected) publishWeb("info", "query", null)
        }, 1000, TimeUnit.MILLISECONDS)
    }

    fun setLight(on: Boolean) {
        require(connected) { "La impresora no está conectada" }
        val data = JSONObject().apply {
            put("type", 2)
            put("status", if (on) 1 else 0)
            put("brightness", if (on) 100 else 0)
        }
        publishWeb("light", "control", data)
        synchronized(stateLock) {
            lightOn = on
            lastUpdated = System.currentTimeMillis()
        }
        onStateChanged()
    }

    fun setPrinterIp(newIp: String) {
        val cleaned = newIp.trim()
        require(Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(cleaned)) { "Dirección IP no válida" }
        printerIp = cleaned
        savePrinterIp(cleaned)
        reconnectAttempts = 0
        clearTimers()
        val old = mqttClient
        mqttClient = null
        try {
            old?.close()
        } catch (_: Exception) {
        }
        synchronized(stateLock) {
            connected = false
            status = "offline"
            errorMsg = null
            lastUpdated = System.currentTimeMillis()
        }
        onStateChanged()
        scheduler.execute { connectLoopStep() }
    }

    fun scanSubnet(subnetPrefix: String): JSONArray {
        val cleaned = subnetPrefix.trim().trimEnd('.')
        require(Regex("^\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}$").matches(cleaned)) {
            "Prefijo de subred no válido (ejemplo: 192.168.10)"
        }
        val pool = Executors.newFixedThreadPool(32)
        val found = JSONArray()
        val futures = (1..254).map { host ->
            pool.submit {
                val ip = "$cleaned.$host"
                try {
                    val text = httpRequest("http://$ip:18910/info", timeoutMs = 1200)
                    val obj = JSONObject(text)
                    if (obj.has("modelName") || obj.optString("deviceType") == "fdm") {
                        synchronized(found) {
                            found.put(JSONObject().apply {
                                put("ip", ip)
                                put("modelName", obj.optString("modelName", "Anycubic"))
                                put("deviceName", obj.optString("deviceName", obj.optString("modelName", "Anycubic")))
                                put("ctrlType", obj.optString("ctrlType", "unknown"))
                                put("modelId", obj.opt("modelId"))
                            })
                        }
                    }
                } catch (_: Exception) {
                }
            }
        }
        for (f in futures) {
            try {
                f.get()
            } catch (_: Exception) {
            }
        }
        pool.shutdownNow()
        return found
    }

    private fun handleMqttMessage(topic: String, payload: String) {
        val msg = try {
            JSONObject(payload)
        } catch (_: Exception) {
            return
        }

        if (topic.endsWith("/response")) {
            val mid = msg.optString("msgid", "")
            if (mid.isNotEmpty()) {
                pendingAcks.remove(mid)?.cancel(false)
            }
            return
        }

        var changed = false
        var triggerFaultPoll = false
        synchronized(stateLock) {
            val prevStatus = status
            val prevProgress = progress
            val prevFilename = filename

            when {
                topic.endsWith("/info/report") -> {
                    applyInfoReport(msg, prevStatus, prevProgress)
                    changed = true
                }
                topic.endsWith("/print/report") -> {
                    applyPrintReport(msg)
                    changed = true
                }
                topic.endsWith("/tempature/report") -> {
                    applyTempReport(msg.optJSONObject("data"))
                    changed = true
                }
                topic.endsWith("/status/report") -> {
                    applyStatusReport(msg)
                    changed = true
                }
                topic.endsWith("/file/report") -> {
                    applyFileReport(msg)
                    changed = true
                }
                topic.endsWith("/light/report") -> {
                    applyLightReport(msg)
                    changed = true
                }
                topic.endsWith("/video/report") -> {
                    videoReady = msg.optString("state") == "initSuccess" || msg.optInt("code") == 200
                    changed = true
                }
                topic.endsWith("/multiColorBox/report") -> {
                    applyMultiColorBoxReport(msg)
                    changed = true
                }
                topic.endsWith("/report") -> {
                    changed = true
                }
            }

            if (!topic.endsWith("/file/report")) {
                if (extractFaultFromReport(topic, msg)) {
                    changed = true
                }
            }

            // Autonomous machine pause detection
            if (prevStatus in setOf("printing", "heating", "leveling") && status == "paused") {
                if (System.currentTimeMillis() - lastUserPauseStopMs > 15_000L) {
                    triggerFaultPoll = true
                    if (activeAlert == null) {
                        setAlertLocked(
                            code = "PAUSA",
                            severity = "warning",
                            title = "Impresión pausada por la impresora",
                            hint = "La máquina detuvo el avance automáticamente (posible aviso en pantalla táctil, filamento o ACE Pro). Revisa la pantalla de la impresora.",
                            rawMsg = ""
                        )
                        changed = true
                    }
                }
            }

            // Auto-clear alert when resuming print cleanly or starting a new job
            val resumedPrinting = status == "printing" && !paused && prevStatus != "printing"
            val startedNewJob = filename.isNotEmpty() && filename != prevFilename &&
                status in setOf("heating", "leveling", "printing")
            if ((resumedPrinting || startedNewJob) && activeAlert != null) {
                activeAlert = null
                saveAlert(null)
                changed = true
            }

            if (changed) {
                lastUpdated = System.currentTimeMillis()
            }
        }

        if (triggerFaultPoll) {
            scheduler.execute {
                publishSlicer("multiColorBox", "getInfo", null)
                publishWeb("print", "query", null)
            }
        }
        if (changed) {
            onStateChanged()
        }
    }

    private fun setAlertLocked(code: String, severity: String, title: String, hint: String, rawMsg: String) {
        val cur = activeAlert
        if (cur != null &&
            cur.optString("code") == code &&
            cur.optString("title") == title &&
            (cur.optString("severity") == severity || cur.optString("severity") == "error")
        ) {
            return
        }
        val alert = JSONObject().apply {
            put("id", UUID.randomUUID().toString())
            put("code", code)
            put("severity", severity)
            put("title", title)
            put("hint", hint)
            put("rawMsg", rawMsg)
            put("timestamp", System.currentTimeMillis())
        }
        activeAlert = alert
        saveAlert(alert)
    }

    private fun extractFaultFromReport(topic: String, msg: JSONObject): Boolean {
        val isGetSlice = topic.endsWith("/print/report") && msg.optString("action") == "getSliceParam"
        if (isGetSlice) return false

        val topState = msg.optString("state", "").lowercase()
        val topCodeStr = if (msg.has("code") && !msg.isNull("code")) msg.opt("code")?.toString()?.trim().orEmpty() else ""
        val topMsg = msg.optString("msg", "").trim()
        val data = msg.optJSONObject("data")

        var foundCode = ""
        var foundMsg = ""
        var slotIdx: Int? = null

        val badTopCode = topCodeStr.isNotEmpty() && topCodeStr !in setOf("200", "0", "null")
        val badTopState = topState in setOf("error", "fault", "failed", "abnormal", "exception")

        if (badTopCode) {
            foundCode = topCodeStr
            foundMsg = topMsg
        } else if (badTopState) {
            foundMsg = topMsg
        }

        if (data != null) {
            val dCode = when {
                data.has("error_code") && !data.isNull("error_code") -> data.opt("error_code")?.toString()?.trim().orEmpty()
                data.has("err_code") && !data.isNull("err_code") -> data.opt("err_code")?.toString()?.trim().orEmpty()
                data.has("reason_code") && !data.isNull("reason_code") -> data.opt("reason_code")?.toString()?.trim().orEmpty()
                data.has("code") && !data.isNull("code") -> data.opt("code")?.toString()?.trim().orEmpty()
                else -> ""
            }
            if (dCode.isNotEmpty() && dCode !in setOf("200", "0", "null")) {
                foundCode = dCode
            }

            val faultObj = data.optJSONObject("fault")
            if (faultObj != null) {
                val fc = faultObj.opt("code")?.toString()?.trim().orEmpty()
                if (fc.isNotEmpty() && fc !in setOf("200", "0", "null")) foundCode = fc
                val fm = faultObj.optString("msg", faultObj.optString("reason", "")).trim()
                if (fm.isNotEmpty()) foundMsg = fm
            } else if (data.has("fault") && data.optInt("fault", 0) > 0 && foundCode.isEmpty()) {
                foundCode = data.optInt("fault", 0).toString()
            }

            val errText = listOf("err_msg", "error", "reason", "msg")
                .map { data.optString(it, "").trim() }
                .firstOrNull { it.isNotEmpty() && it.lowercase() !in setOf("done", "ok", "success") }
            if (!errText.isNullOrEmpty() && foundMsg.isEmpty()) {
                foundMsg = errText
            }
            if (data.has("slot_index") && data.optInt("slot_index", -1) >= 0) {
                slotIdx = data.optInt("slot_index", -1)
            }
        }

        val isFaultTopic = topic.endsWith("/fault/report") || topic.endsWith("/error/report") || topic.endsWith("/exception/report")
        if (foundCode.isEmpty() && !badTopState && !(isFaultTopic && foundMsg.isNotEmpty())) {
            return false
        }

        val resolved = ErrorCatalog.resolve(foundCode, foundMsg, slotIdx)
        if (resolved.isUserAction) {
            lastUserPauseStopMs = System.currentTimeMillis()
            return false
        }

        setAlertLocked(
            code = resolved.code,
            severity = resolved.severity,
            title = resolved.title,
            hint = resolved.hint,
            rawMsg = resolved.rawMsg
        )
        return true
    }

    private fun applyMultiColorBoxReport(msg: JSONObject) {
        val data = msg.optJSONObject("data") ?: return
        val boxes = data.optJSONArray("multi_color_box") ?: return
        if (boxes.length() == 0) return

        val box = boxes.optJSONObject(0) ?: return
        val slotsOut = JSONArray()
        val slotsArr = box.optJSONArray("slots")
        if (slotsArr != null) {
            for (i in 0 until slotsArr.length()) {
                val s = slotsArr.optJSONObject(i) ?: continue
                slotsOut.put(JSONObject().apply {
                    put("index", s.optInt("index", i))
                    put("type", s.optString("type", ""))
                    put("status", s.optInt("status", 0))
                    put("color", s.optJSONArray("color") ?: JSONArray())
                })
            }
        }

        val feedStatus = box.optJSONObject("feed_status")
        val feedCode = feedStatus?.optInt("code", 200) ?: 200
        val feedSlot = feedStatus?.optInt("slot_index", -1) ?: -1

        acePro = JSONObject().apply {
            put("connected", true)
            put("temp", box.optInt("temp", 0))
            put("loadedSlot", box.optInt("loaded_slot", -1))
            put("feedCode", feedCode)
            put("slots", slotsOut)
        }

        if (feedCode != 200 && feedCode != 0) {
            val resolved = ErrorCatalog.resolve(
                feedCode.toString(),
                msg.optString("msg", ""),
                if (feedSlot >= 0) feedSlot else null
            )
            if (!resolved.isUserAction) {
                setAlertLocked(resolved.code, resolved.severity, resolved.title, resolved.hint, resolved.rawMsg)
            }
        } else if (box.optInt("fault", 0) > 0) {
            val resolved = ErrorCatalog.resolve(
                box.optInt("fault", 0).toString(),
                msg.optString("msg", ""),
                if (feedSlot >= 0) feedSlot else null
            )
            if (!resolved.isUserAction) {
                setAlertLocked(resolved.code, resolved.severity, resolved.title, resolved.hint, resolved.rawMsg)
            }
        }
    }

    private fun applyInfoReport(msg: JSONObject, prevStatus: String, prevProgress: Int) {
        val data = msg.optJSONObject("data") ?: return
        if (data.has("printerName")) printerName = data.optString("printerName", printerName)
        if (data.has("model")) model = data.optString("model", model)
        if (data.has("version")) firmwareVersion = data.optString("version", firmwareVersion)
        if (data.has("print_speed_mode") && !data.isNull("print_speed_mode")) {
            speedMode = data.optInt("print_speed_mode", speedMode)
        }
        if (data.has("fan_speed_pct")) partFanPct = data.optInt("fan_speed_pct", 0)
        if (data.has("aux_fan_speed_pct")) auxFanPct = data.optInt("aux_fan_speed_pct", 0)
        if (data.has("box_fan_level")) boxFanPct = data.optInt("box_fan_level", 0)

        applyTempReport(data.optJSONObject("temp"))

        val p = data.optJSONObject("project")
        if (p != null) {
            if (p.has("remain_time")) remainTimeMin = p.optInt("remain_time", 0)
            if (p.has("print_time")) printTimeMin = p.optInt("print_time", 0)
            if (p.has("progress")) progress = p.optInt("progress", 0)
            if (p.has("curr_layer")) currLayer = p.optInt("curr_layer", 0)
            if (p.has("total_layers")) totalLayers = p.optInt("total_layers", 0)
            if (p.has("supplies_usage")) suppliesUsageMm = p.optInt("supplies_usage", 0)
            if (p.has("filename")) {
                val fn = p.optString("filename", "")
                if (fn.isNotEmpty() && fn != filename) {
                    filename = fn
                    displayName = fn
                    thumbnailDataUrl = null
                    layerHeight = null
                    filamentType = ""
                    sizeX = null
                    sizeY = null
                    sizeZ = null
                    jobPrepStartMs = System.currentTimeMillis()
                } else if (fn.isNotEmpty() && displayName.isEmpty()) {
                    displayName = fn
                }
            }
            if (p.has("task_id") && !p.isNull("task_id")) taskId = p.opt("task_id")?.toString() ?: "-1"
            if (p.has("pause")) paused = p.optInt("pause", 0) != 0

            val pst = p.optString("state", "").lowercase()
            rawState = pst.ifEmpty { data.optString("state", "") }
            val printStatus = p.optInt("print_status", 0)
            status = when {
                p.optInt("pause", 0) == 1 || pst == "paused" || pst == "pause" -> "paused"
                pst == "printing" || printStatus == 1 -> "printing"
                pst == "preheating" || pst == "heating" -> "heating"
                pst in setOf("auto_leveling", "leveling", "vibration_compensation", "flow_calibration") -> "leveling"
                pst == "stopping" -> "stopping"
                pst == "finish" || pst == "finished" -> "finished"
                pst in setOf("stoped", "stopped", "free", "idle") -> "idle"
                data.optString("state") == "busy" || printStatus > 0 -> "printing"
                else -> status
            }
        } else {
            val dState = data.optString("state", "")
            if (dState == "free" || dState == "idle") {
                rawState = dState
                status = "idle"
                paused = false
            } else if (dState.isNotEmpty()) {
                rawState = dState
            }
            val lp = data.optJSONObject("last_project")
            if (lp != null &&
                prevStatus in setOf("printing", "heating", "leveling") &&
                prevProgress < 99 &&
                lp.optInt("pause", 0) == 4 &&
                System.currentTimeMillis() - lastUserPauseStopMs > 15_000L &&
                activeAlert == null
            ) {
                setAlertLocked(
                    code = "DETENIDA",
                    severity = "warning",
                    title = "Impresión detenida por la impresora",
                    hint = "El trabajo se interrumpió antes de terminar (posible fallo en pantalla o corte). Revisa la pantalla de la impresora.",
                    rawMsg = ""
                )
            }
        }
    }

    private fun applyPrintReport(msg: JSONObject) {
        val data = msg.optJSONObject("data")
        if (msg.optString("action") == "getSliceParam") {
            val sp = data?.optJSONObject("slice_param") ?: return
            if (sp.has("layer_height")) layerHeight = sp.optDouble("layer_height")
            if (sp.has("filament_type")) filamentType = sp.optString("filament_type", "")
            if (sp.has("size_x") && sp.has("size_y") && sp.has("size_z")) {
                sizeX = sp.optDouble("size_x")
                sizeY = sp.optDouble("size_y")
                sizeZ = sp.optDouble("size_z")
            }
            return
        }

        if (data != null) {
            if (data.has("progress")) progress = data.optInt("progress", 0)
            if (data.has("remain_time")) remainTimeMin = data.optInt("remain_time", 0)
            if (data.has("print_time")) printTimeMin = data.optInt("print_time", 0)
            if (data.has("curr_layer")) currLayer = data.optInt("curr_layer", 0)
            if (data.has("total_layers")) totalLayers = data.optInt("total_layers", 0)
            if (data.has("filename")) {
                val fn = data.optString("filename", "")
                if (fn.isNotEmpty() && fn != filename) {
                    filename = fn
                    displayName = fn
                    thumbnailDataUrl = null
                    layerHeight = null
                    filamentType = ""
                    sizeX = null
                    sizeY = null
                    sizeZ = null
                    jobPrepStartMs = System.currentTimeMillis()
                }
            }
            if (data.has("display_filename")) {
                val dfn = data.optString("display_filename", "")
                if (dfn.isNotEmpty()) displayName = dfn
            } else if (filename.isNotEmpty() && displayName.isEmpty()) {
                displayName = filename
            }
            if (data.has("supplies_usage")) suppliesUsageMm = data.optInt("supplies_usage", 0)
            if (data.has("taskid") && !data.isNull("taskid")) taskId = data.opt("taskid")?.toString() ?: "-1"
        }

        val st = msg.optString("state", "").lowercase()
        if (st.isNotEmpty()) {
            rawState = st
            when (st) {
                "printing" -> {
                    status = "printing"
                    paused = false
                }
                "paused", "pause" -> {
                    status = "paused"
                    paused = true
                }
                "stopping" -> status = "stopping"
                "stoped", "stopped" -> {
                    status = "idle"
                    paused = false
                }
                "finish", "finished", "done" -> {
                    status = "finished"
                    paused = false
                }
                "preheating", "heating" -> status = "heating"
                "auto_leveling", "leveling" -> status = "leveling"
            }
        }
    }

    private fun applyTempReport(t: JSONObject?) {
        if (t == null) return
        if (t.has("curr_nozzle_temp")) nozzleCurr = t.optDouble("curr_nozzle_temp", 0.0)
        if (t.has("target_nozzle_temp")) nozzleTarget = t.optDouble("target_nozzle_temp", 0.0)
        if (t.has("curr_hotbed_temp")) bedCurr = t.optDouble("curr_hotbed_temp", 0.0)
        if (t.has("target_hotbed_temp")) bedTarget = t.optDouble("target_hotbed_temp", 0.0)
        if (t.has("curr_chamber_temp")) chamberCurr = t.optDouble("curr_chamber_temp", 0.0)
        if (t.has("target_chamber_temp")) chamberTarget = t.optDouble("target_chamber_temp", 0.0)
    }

    private fun applyStatusReport(msg: JSONObject) {
        val st = msg.optString("state", "").lowercase()
        if (st.isEmpty()) return
        rawState = st
        if (st == "free" || st == "idle") {
            status = "idle"
            paused = false
        } else if (st == "busy" && status == "offline") {
            status = "busy"
        }
    }

    private fun applyFileReport(msg: JSONObject) {
        val thumb = msg.optJSONObject("data")?.optJSONObject("file_details")?.optString("thumbnail", "") ?: ""
        if (thumb.isNotEmpty()) {
            thumbnailDataUrl = if (thumb.startsWith("data:")) thumb else "data:image/png;base64,$thumb"
        }
    }

    private fun applyLightReport(msg: JSONObject) {
        val d = msg.optJSONObject("data") ?: return
        val lights = d.optJSONArray("lights")
        val item = if (lights != null && lights.length() > 0) {
            (0 until lights.length()).map { lights.optJSONObject(it) }
                .firstOrNull { it != null && it.optInt("type", -1) == 2 }
                ?: lights.optJSONObject(0)
        } else {
            d
        }
        if (item != null && item.has("status")) {
            lightOn = item.optInt("status", 0) == 1
        }
    }

    fun dispose() {
        disposed = true
        clearTimers()
        try {
            mqttClient?.close()
        } catch (_: Exception) {
        }
        mqttClient = null
        scheduler.shutdownNow()
    }
}
