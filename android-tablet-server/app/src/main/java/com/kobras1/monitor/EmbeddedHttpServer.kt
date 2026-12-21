package com.kobras1.monitor

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class EmbeddedHttpServer(
    private val context: Context,
    private val port: Int,
    private val anycubicManager: AnycubicLanManager,
    private val flvRelay: FlvRelayManager,
    private val filamentStore: FilamentStore,
    private val photoImporter: FilamentPhotoImporter
) {
    private val pool = Executors.newCachedThreadPool()
    private val keepAliveScheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val sseClients = CopyOnWriteArrayList<OutputStream>()

    @Volatile
    private var running = false
    private var serverSocket: ServerSocket? = null

    fun start() {
        if (running) return
        running = true
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress("0.0.0.0", port))
        serverSocket = ss

        keepAliveScheduler.scheduleAtFixedRate({
            if (sseClients.isEmpty()) return@scheduleAtFixedRate
            val ping = ": keepalive\n\n".toByteArray(Charsets.UTF_8)
            for (out in sseClients) {
                try {
                    synchronized(out) {
                        out.write(ping)
                        out.flush()
                    }
                } catch (_: Exception) {
                    sseClients.remove(out)
                }
            }
        }, 15, 15, TimeUnit.SECONDS)

        Thread({
            while (running) {
                try {
                    val sock = ss.accept()
                    pool.execute { handleSocket(sock) }
                } catch (_: Exception) {
                    if (!running) break
                }
            }
        }, "KobraHttpAccept").start()
    }

    fun buildFullStateJson(): JSONObject {
        val state = anycubicManager.getStateJson()
        state.put("filaments", filamentStore.listJson())
        state.put("hasGeminiKey", photoImporter.hasGeminiKey())
        state.put("hostDevice", "android-tablet")
        state.put("serverTime", System.currentTimeMillis())
        return state
    }

    fun broadcastState() {
        if (sseClients.isEmpty()) return
        val bytes = ("data: " + buildFullStateJson().toString() + "\n\n").toByteArray(Charsets.UTF_8)
        for (out in sseClients) {
            try {
                synchronized(out) {
                    out.write(bytes)
                    out.flush()
                }
            } catch (_: Exception) {
                sseClients.remove(out)
            }
        }
    }

    private fun handleSocket(socket: Socket) {
        var keepOpen = false
        try {
            socket.soTimeout = 15000
            socket.tcpNoDelay = true
            val input = BufferedInputStream(socket.getInputStream(), 8192)
            val out = socket.getOutputStream()

            val headerBytes = readHttpHeader(input) ?: return
            val headerText = String(headerBytes, Charsets.ISO_8859_1)
            val lines = headerText.split("\r\n")
            if (lines.isEmpty()) return

            val reqParts = lines[0].split(" ")
            if (reqParts.size < 2) return
            val method = reqParts[0].uppercase()
            val rawTarget = reqParts[1]

            val qIdx = rawTarget.indexOf('?')
            val pathname = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
            val queryStr = if (qIdx >= 0) rawTarget.substring(qIdx + 1) else ""

            var contentLength = 0
            for (i in 1 until lines.size) {
                val colon = lines[i].indexOf(':')
                if (colon > 0) {
                    val name = lines[i].substring(0, colon).trim().lowercase()
                    if (name == "content-length") {
                        contentLength = lines[i].substring(colon + 1).trim().toIntOrNull() ?: 0
                    }
                }
            }

            val maxBodyBytes = when (pathname) {
                "/api/filaments/import-photo" -> 12 * 1024 * 1024
                "/api/filaments/bulk" -> 512 * 1024
                else -> 262144
            }

            if (pathname == "/api/filaments/import-photo" || pathname == "/api/ai-settings") {
                socket.soTimeout = 60000
            }

            if (contentLength > maxBodyBytes) {
                sendJson(
                    out,
                    413,
                    JSONObject().put("ok", false).put("error", "Imagen demasiado grande (máx 12 MB)").toString()
                )
                return
            }

            val bodyBytes = if (contentLength > 0) {
                readExactBytes(input, contentLength)
            } else {
                ByteArray(0)
            }

            when {
                method == "GET" && pathname == "/api/state" -> {
                    sendJson(out, 200, buildFullStateJson().toString())
                }
                method == "GET" && pathname == "/api/events" -> {
                    keepOpen = true
                    socket.soTimeout = 0
                    val hdr = buildString {
                        append("HTTP/1.1 200 OK\r\n")
                        append("Content-Type: text/event-stream; charset=utf-8\r\n")
                        append("Cache-Control: no-cache, no-transform\r\n")
                        append("Connection: keep-alive\r\n\r\n")
                    }
                    out.write(hdr.toByteArray(Charsets.US_ASCII))
                    val initial = ("data: " + buildFullStateJson().toString() + "\n\n").toByteArray(Charsets.UTF_8)
                    out.write(initial)
                    out.flush()
                    sseClients.add(out)
                    // Block thread until client closes socket
                    while (running && sseClients.contains(out)) {
                        val b = input.read()
                        if (b < 0) break
                    }
                    sseClients.remove(out)
                }
                method == "GET" && pathname == "/api/camera.flv" -> {
                    keepOpen = true
                    socket.soTimeout = 0
                    flvRelay.serveClient(out)
                }
                method == "POST" && pathname == "/api/camera/wake" -> {
                    anycubicManager.startVideoCapture()
                    sendJson(out, 200, JSONObject().put("ok", true).toString())
                }
                method == "POST" && pathname == "/api/alert/dismiss" -> {
                    anycubicManager.dismissAlert()
                    sendJson(out, 200, JSONObject().put("ok", true).toString())
                }
                method == "POST" && pathname == "/api/control" -> {
                    val body = parseJsonBody(bodyBytes)
                    val action = body.optString("action", "")
                    when (action) {
                        "pause", "resume", "stop" -> {
                            anycubicManager.controlPrint(action)
                            sendJson(out, 200, JSONObject().put("ok", true).put("action", action).toString())
                        }
                        "light" -> {
                            val on = body.optBoolean("on", false)
                            anycubicManager.setLight(on)
                            sendJson(out, 200, JSONObject().put("ok", true).put("lightOn", on).toString())
                        }
                        "refresh" -> {
                            anycubicManager.queryAll()
                            sendJson(out, 200, JSONObject().put("ok", true).toString())
                        }
                        else -> sendJson(out, 400, JSONObject().put("ok", false).put("error", "Acción no reconocida").toString())
                    }
                }
                method == "GET" && pathname == "/api/network" -> {
                    sendJson(out, 200, getNetworkInfoJson().toString())
                }
                method == "GET" && pathname == "/api/filaments" -> {
                    val resp = JSONObject().put("ok", true).put("filaments", filamentStore.listJson())
                    sendJson(out, 200, resp.toString())
                }
                method == "POST" && pathname == "/api/filaments" -> {
                    val body = parseJsonBody(bodyBytes)
                    val created = filamentStore.create(body)
                    val resp = JSONObject().put("ok", true).put("filament", created).put("filaments", filamentStore.listJson())
                    sendJson(out, 200, resp.toString())
                }
                method == "POST" && pathname == "/api/filaments/update" -> {
                    val body = parseJsonBody(bodyBytes)
                    val updated = filamentStore.update(body.optString("id", ""), body)
                    val resp = JSONObject().put("ok", true).put("filament", updated).put("filaments", filamentStore.listJson())
                    sendJson(out, 200, resp.toString())
                }
                method == "POST" && pathname == "/api/filaments/delete" -> {
                    val body = parseJsonBody(bodyBytes)
                    filamentStore.remove(body.optString("id", ""))
                    val resp = JSONObject().put("ok", true).put("filaments", filamentStore.listJson())
                    sendJson(out, 200, resp.toString())
                }
                method == "GET" && pathname == "/api/ai-settings" -> {
                    val info = photoImporter.getSettingsJson()
                    info.put("ok", true)
                    sendJson(out, 200, info.toString())
                }
                method == "POST" && pathname == "/api/ai-settings" -> {
                    val body = parseJsonBody(bodyBytes)
                    val apiKey = body.optString("geminiApiKey", "").trim()
                    var model = body.optString("geminiModel", "").trim()
                    if (apiKey.isNotEmpty() && body.optBoolean("verify", true)) {
                        val discovered = photoImporter.verifyGeminiKey(apiKey)
                        if (model.isEmpty()) model = discovered
                    }
                    val info = photoImporter.saveSettings(apiKey, model)
                    info.put("ok", true)
                    broadcastState()
                    sendJson(out, 200, info.toString())
                }
                method == "POST" && pathname == "/api/filaments/import-photo" -> {
                    val body = parseJsonBody(bodyBytes)
                    val imageDataUrl = body.optString("imageDataUrl", "")
                    try {
                        val result = photoImporter.extractSpoolsFromImage(imageDataUrl)
                        val created = filamentStore.createMany(result.spools)
                        val resp = JSONObject().apply {
                            put("ok", true)
                            put("engine", result.engine)
                            put("model", result.model ?: JSONObject.NULL)
                            put("count", created.length())
                            put("created", created)
                            put("filaments", filamentStore.listJson())
                        }
                        sendJson(out, 200, resp.toString())
                    } catch (ex: NoGeminiKeyException) {
                        val resp = JSONObject().apply {
                            put("ok", false)
                            put("code", "NO_GEMINI_KEY")
                            put("error", ex.message ?: "Falta configurar clave de Gemini")
                        }
                        sendJson(out, 200, resp.toString())
                    }
                }
                method == "POST" && pathname == "/api/filaments/bulk" -> {
                    val body = parseJsonBody(bodyBytes)
                    val rawItems = body.optJSONArray("items") ?: JSONArray()
                    val normalized = photoImporter.normalizeBulkItems(rawItems)
                    if (normalized.length() == 0) {
                        sendJson(out, 400, JSONObject().put("ok", false).put("error", "No se encontró ninguna bobina válida para añadir").toString())
                    } else {
                        val created = filamentStore.createMany(normalized)
                        val resp = JSONObject().apply {
                            put("ok", true)
                            put("count", created.length())
                            put("created", created)
                            put("filaments", filamentStore.listJson())
                        }
                        sendJson(out, 200, resp.toString())
                    }
                }
                method == "POST" && pathname == "/api/filaments/delete-many" -> {
                    val body = parseJsonBody(bodyBytes)
                    val ids = body.optJSONArray("ids") ?: JSONArray()
                    val removed = filamentStore.removeMany(ids)
                    val resp = JSONObject().apply {
                        put("ok", true)
                        put("removed", removed)
                        put("filaments", filamentStore.listJson())
                    }
                    sendJson(out, 200, resp.toString())
                }
                method == "POST" && pathname == "/api/settings" -> {
                    val body = parseJsonBody(bodyBytes)
                    val ip = body.optString("printerIp", "")
                    anycubicManager.setPrinterIp(ip)
                    flvRelay.resetUpstream()
                    sendJson(out, 200, JSONObject().put("ok", true).put("printerIp", anycubicManager.printerIp).toString())
                }
                method == "POST" && pathname == "/api/scan" -> {
                    val body = parseJsonBody(bodyBytes)
                    val prefix = body.optString("subnetPrefix", "192.168.10").ifEmpty { "192.168.10" }
                    val printers = anycubicManager.scanSubnet(prefix)
                    sendJson(out, 200, JSONObject().put("ok", true).put("printers", printers).toString())
                }
                method == "GET" -> {
                    serveAsset(out, pathname)
                }
                else -> {
                    sendText(out, 405, "Método no permitido")
                }
            }
        } catch (e: Exception) {
            try {
                if (!keepOpen && !socket.isClosed) {
                    sendJson(
                        socket.getOutputStream(),
                        500,
                        JSONObject().put("ok", false).put("error", e.message ?: "Error interno").toString()
                    )
                }
            } catch (_: Exception) {
            }
        } finally {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun readHttpHeader(input: BufferedInputStream): ByteArray? {
        val out = ByteArrayOutputStream(512)
        var state = 0
        while (out.size() < 16384) {
            val b = input.read()
            if (b < 0) return if (out.size() == 0) null else out.toByteArray()
            out.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> return out.toByteArray()
                b == '\r'.code -> 1
                else -> 0
            }
        }
        return null
    }

    private fun readExactBytes(input: BufferedInputStream, len: Int): ByteArray {
        val buf = ByteArray(len)
        var read = 0
        while (read < len) {
            val n = input.read(buf, read, len - read)
            if (n < 0) break
            read += n
        }
        return if (read == len) buf else buf.copyOf(read)
    }

    private fun parseJsonBody(bytes: ByteArray): JSONObject {
        if (bytes.isEmpty()) return JSONObject()
        return JSONObject(String(bytes, Charsets.UTF_8))
    }

    private fun serveAsset(out: OutputStream, rawPath: String) {
        val decoded = URLDecoder.decode(rawPath, "UTF-8")
        val rel = if (decoded == "/") "index.html" else decoded.trimStart('/')
        if (rel.contains("..")) {
            sendText(out, 403, "Acceso denegado")
            return
        }
        val assetPath = "public/$rel"
        val bytes = try {
            context.assets.open(assetPath).use { it.readBytes() }
        } catch (_: Exception) {
            sendText(out, 404, "Archivo no encontrado")
            return
        }

        val mime = when {
            rel.endsWith(".html") -> "text/html; charset=utf-8"
            rel.endsWith(".css") -> "text/css; charset=utf-8"
            rel.endsWith(".js") -> "application/javascript; charset=utf-8"
            rel.endsWith(".json") -> "application/json; charset=utf-8"
            rel.endsWith(".svg") -> "image/svg+xml; charset=utf-8"
            rel.endsWith(".png") -> "image/png"
            rel.endsWith(".ico") -> "image/x-icon"
            else -> "application/octet-stream"
        }
        val cache = if (rel.startsWith("vendor/")) "public, max-age=86400" else "no-cache"

        val hdr = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: $mime\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Cache-Control: $cache\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        out.write(bytes)
        out.flush()
    }

    private fun sendJson(out: OutputStream, code: Int, json: String) {
        val bytes = json.toByteArray(Charsets.UTF_8)
        val hdr = buildString {
            append("HTTP/1.1 $code ${reason(code)}\r\n")
            append("Content-Type: application/json; charset=utf-8\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        out.write(bytes)
        out.flush()
    }

    private fun sendText(out: OutputStream, code: Int, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        val hdr = buildString {
            append("HTTP/1.1 $code ${reason(code)}\r\n")
            append("Content-Type: text/plain; charset=utf-8\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        out.write(bytes)
        out.flush()
    }

    private fun reason(code: Int): String = when (code) {
        200 -> "OK"
        400 -> "Bad Request"
        403 -> "Forbidden"
        404 -> "Not Found"
        405 -> "Method Not Allowed"
        413 -> "Payload Too Large"
        else -> "Internal Server Error"
    }

    fun getNetworkInfoJson(): JSONObject {
        val candidates = mutableListOf<Triple<Int, String, String>>()
        var tailscaleUrl: String? = null

        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val name = iface.name ?: ""
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr !is Inet4Address || addr.isLoopbackAddress) continue
                    val ip = addr.hostAddress ?: continue
                    if (ip.startsWith("169.254.")) continue

                    val parts = ip.split(".").mapNotNull { it.toIntOrNull() }
                    val isTs = parts.size == 4 && parts[0] == 100 && parts[1] in 64..127
                    if (isTs || name.contains("tun", ignoreCase = true) || name.contains("tailscale", ignoreCase = true)) {
                        if (tailscaleUrl == null && isTs) {
                            tailscaleUrl = "http://$ip:$port"
                        }
                        continue
                    }

                    val isPrivate = parts.size == 4 && (
                        (parts[0] == 192 && parts[1] == 168) ||
                            parts[0] == 10 ||
                            (parts[0] == 172 && parts[1] in 16..31)
                        )
                    if (isPrivate) {
                        val prio = when {
                            name.startsWith("wlan") || name.contains("wifi", ignoreCase = true) -> 1
                            name.startsWith("eth") -> 2
                            else -> 5
                        }
                        candidates.add(Triple(prio, name, ip))
                    }
                }
            }
        } catch (_: Exception) {
        }

        candidates.sortWith(compareBy<Triple<Int, String, String>> { it.first }.thenBy { it.third })
        val lanUrls = JSONArray()
        for (c in candidates) {
            lanUrls.put("http://${c.third}:$port")
        }
        val primary = if (lanUrls.length() > 0) lanUrls.getString(0) else "http://127.0.0.1:$port"

        return JSONObject().apply {
            put("port", port)
            put("printerIp", anycubicManager.printerIp)
            put("primaryLanUrl", primary)
            put("lanUrls", lanUrls)
            put("tailscaleUrl", tailscaleUrl ?: JSONObject.NULL)
        }
    }

    fun stop() {
        running = false
        keepAliveScheduler.shutdownNow()
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        sseClients.clear()
        pool.shutdownNow()
    }
}
