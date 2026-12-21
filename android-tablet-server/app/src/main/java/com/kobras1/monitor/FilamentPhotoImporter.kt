package com.kobras1.monitor

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.Normalizer
import java.util.Locale
import javax.net.ssl.HttpsURLConnection

class NoGeminiKeyException(message: String) : Exception(message)

data class PhotoExtractionResult(
    val spools: JSONArray,
    val engine: String,
    val model: String?
)

class FilamentPhotoImporter(private val settingsFile: File) {
    private val lock = Any()

    @Volatile
    private var cachedDiscoveredModel: String? = null

    companion object {
        private val PREFERRED_FLASH_MODELS = listOf(
            "gemini-3.8-flash",
            "gemini-flash-latest",
            "gemini-2.5-flash"
        )
        private val LITE_FALLBACK_MODELS = listOf(
            "gemini-3.5-flash-lite",
            "gemini-flash-lite-latest"
        )

        private val EXTRACTION_PROMPT = """
            Analiza esta imagen (captura de pedido de tienda 3D como Winkle, Amazon, AliExpress, Sunlu, Bambu Lab, o foto de bobinas/cajas de filamento).
            Extrae TODAS las bobinas de filamento de impresora 3D que aparezcan.
            Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
            {
              "spools": [
                {
                  "name": "Nombre limpio en español (sin códigos numéricos de tienda, sin peso, sin diámetro, sin × 1)",
                  "material": "PLA | PLA+ | PETG | TPU | ABS | ASA | Otro",
                  "colorName": "Nombre limpio del color en español (sin números iniciales de catálogo)",
                  "colorHex": "#rrggbb",
                  "gramsInitial": 1000,
                  "quantity": 1,
                  "notes": "Acabado o detalles si aplica (ej. Satinado, Glitter, Tricolor (Verde, Morado y Azul), Arcoiris Dark)"
                }
              ]
            }

            Reglas IMPORTANTES:
            1. IGNORA líneas de cabecera/totales (PRODUCTO, TOTAL, Envío) y líneas genéricas de regalo/paquete sin material ni color como "Bobina × 1000 g × 1 — 0,00 €" o "Bobina × 300 g × 1 — 0,00 €".
            2. SÍ INCLUYE bobinas de regalo que especifiquen material y color, por ejemplo "Bobina PLA+ Blanco 1000 g 1.75 mm × 1 — 0,00 €".
            3. Quita los códigos numéricos delante del color (ej. "14 AMARILLO FLÚOR" -> colorName: "Amarillo Flúor", "61 PIEL" -> "Piel", "07 GRIS" -> "Gris", "82 MARRÓN CHOCOLATE" -> "Marrón Chocolate").
            4. Respeta el peso exacto de cada bobina (800 g -> 800, 850 g -> 850, 1000 g / 1 kg -> 1000). Si no se indica, usa 1000.
            5. Respeta la cantidad exacta en "quantity" (ej. "PLA+ × 2" -> quantity: 2).
        """.trimIndent()

        private val COLOR_CATALOG: List<Pair<List<String>, String>> = listOf(
            listOf("marron chocolate", "chocolate") to "#5c3a21",
            listOf("amarillo fluor", "amarillo neon", "fluor amarillo") to "#d9f900",
            listOf("verde fluor", "verde lima", "verde neon", "lima") to "#84cc16",
            listOf("verde oliva", "verde militar", "oliva", "olive") to "#4d7c0f",
            listOf("verde menta", "menta", "mint") to "#2dd4bf",
            listOf("azul marino", "navy") to "#1e3a8a",
            listOf("azul claro", "azul cielo", "celeste", "sky blue", "sky") to "#38bdf8",
            listOf("tricolor oceano", "oceano", "ocean", "cian", "cyan") to "#0ea5e9",
            listOf("arcoiris", "arco iris", "rainbow", "multicolor", "tricolor", "bicolor") to "#6366f1",
            listOf("amarillo", "yellow") to "#eab308",
            listOf("naranja", "mandarina", "orange") to "#f97316",
            listOf("carmesi", "crimson", "burdeos", "granate", "rojo", "red") to "#ef4444",
            listOf("fucsia", "fuchsia", "magenta") to "#d946ef",
            listOf("rosa", "pink", "sakura") to "#ec4899",
            listOf("piel", "carne", "beige", "arena", "crema", "skin", "peach", "sand") to "#f2c6a0",
            listOf("dorado", "oro", "gold") to "#d4af37",
            listOf("bronce", "cobre", "bronze", "copper") to "#c2410c",
            listOf("marron", "madera", "cafe", "roble", "nogal", "brown", "wood", "coffee") to "#92400e",
            listOf("blanco", "marfil", "hueso", "white", "ivory", "bone") to "#f8fafc",
            listOf("negro", "carbon", "antracita", "black", "charcoal") to "#1e293b",
            listOf("plata", "plateado", "silver") to "#cbd5e1",
            listOf("gris", "ceniza", "gray", "grey", "ash") to "#64748b",
            listOf("verde", "green") to "#22c55e",
            listOf("turquesa", "aguamarina", "turquoise", "teal") to "#14b8a6",
            listOf("azul", "blue") to "#2563eb",
            listOf("morado", "violeta", "purpura", "lila", "lavanda", "purple", "violet") to "#8b5cf6",
            listOf("transparente", "translucido", "cristal", "natural", "clear") to "#e2e8f0"
        )

        private val BLUE_KEYS = listOf("azul", "blue", "oceano", "ocean", "cian", "cyan", "celeste", "turquesa", "teal", "navy")
        private val LOWER_WORDS = setOf("de", "del", "la", "el", "y", "con", "en")
    }

    private fun loadRawSettings(): Pair<String, String> {
        synchronized(lock) {
            if (!settingsFile.exists()) return "" to ""
            return try {
                val obj = JSONObject(settingsFile.readText(Charsets.UTF_8))
                obj.optString("geminiApiKey", "").trim() to obj.optString("geminiModel", "").trim()
            } catch (_: Exception) {
                "" to ""
            }
        }
    }

    fun hasGeminiKey(): Boolean {
        val (key, _) = loadRawSettings()
        return key.isNotEmpty()
    }

    fun getSettingsJson(): JSONObject {
        val (key, model) = loadRawSettings()
        val masked = when {
            key.isEmpty() -> ""
            key.length > 8 -> key.substring(0, 4) + "..." + key.substring(key.length - 4)
            else -> "****"
        }
        return JSONObject().apply {
            put("hasGeminiKey", key.isNotEmpty())
            put("maskedKey", masked)
            put("geminiModel", model)
        }
    }

    fun saveSettings(apiKey: String, model: String = ""): JSONObject {
        val cleanKey = apiKey.trim()
        val cleanModel = model.trim()
        synchronized(lock) {
            val obj = JSONObject().apply {
                put("geminiApiKey", cleanKey)
                put("geminiModel", cleanModel)
            }
            settingsFile.writeText(obj.toString(2) + "\n", Charsets.UTF_8)
            cachedDiscoveredModel = null
        }
        return getSettingsJson()
    }

    fun verifyGeminiKey(apiKey: String): String {
        val cleanKey = apiKey.trim()
        require(cleanKey.isNotEmpty()) { "Introduce una clave de API de Gemini" }

        val url = "https://generativelanguage.googleapis.com/v1beta/models?key=" +
            URLEncoder.encode(cleanKey, "UTF-8")
        val (status, data) = httpJsonRequest(url, "GET", null, 12000, 15000)
        if (status != 200) {
            val apiMsg = data.optJSONObject("error")?.optString("message", "")?.ifEmpty { "HTTP $status" } ?: "HTTP $status"
            throw IllegalArgumentException("Clave de API de Gemini no válida ($apiMsg)")
        }

        val best = pickBestFlashModel(data.optJSONArray("models"))
        if (best != null) {
            cachedDiscoveredModel = best
        }
        return best ?: PREFERRED_FLASH_MODELS[0]
    }

    fun extractSpoolsFromImage(imageDataUrl: String): PhotoExtractionResult {
        val raw = imageDataUrl.trim()
        val regex = Regex("^data:(image/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\\r\\n]+)$")
        val match = regex.matchEntire(raw)
            ?: throw IllegalArgumentException("Imagen no válida. Sube un archivo PNG, JPG o WebP.")

        val mimeType = match.groupValues[1].lowercase(Locale.ROOT)
        val base64Data = match.groupValues[2].replace(Regex("\\s+"), "")
        if (base64Data.isEmpty()) {
            throw IllegalArgumentException("La imagen está vacía.")
        }

        val (apiKey, savedModel) = loadRawSettings()
        if (apiKey.isEmpty()) {
            throw NoGeminiKeyException("Configura tu clave gratuita de Gemini Vision para leer capturas de pedidos automáticamente.")
        }

        val candidates = mutableListOf<String>()
        fun addUnique(m: String?) {
            val clean = (m ?: "").trim()
            if (clean.isNotEmpty() && !candidates.contains(clean)) {
                candidates.add(clean)
            }
        }
        addUnique(savedModel)
        addUnique(cachedDiscoveredModel)
        for (m in PREFERRED_FLASH_MODELS) addUnique(m)

        val requestBody = JSONObject().apply {
            put("contents", JSONArray().put(JSONObject().apply {
                put("parts", JSONArray().apply {
                    put(JSONObject().put("text", EXTRACTION_PROMPT))
                    put(JSONObject().put("inline_data", JSONObject().apply {
                        put("mime_type", mimeType)
                        put("data", base64Data)
                    }))
                })
            }))
            put("generationConfig", JSONObject().apply {
                put("temperature", 0.1)
                put("responseMimeType", "application/json")
            })
        }

        var lastError: Exception? = null
        var discoveredTried = false
        var idx = 0
        while (idx < candidates.size) {
            val model = candidates[idx]
            idx++
            val url = "https://generativelanguage.googleapis.com/v1beta/models/" +
                URLEncoder.encode(model, "UTF-8") +
                ":generateContent?key=" + URLEncoder.encode(apiKey, "UTF-8")

            val (status, data) = httpJsonRequest(url, "POST", requestBody.toString(), 15000, 45000)
            if (status == 200) {
                cachedDiscoveredModel = model
                val rawSpools = parseGeminiResponseJson(data)
                val normalized = normalizeAndExpandSpools(rawSpools)
                if (normalized.length() == 0) {
                    throw IllegalStateException("No se detectó ninguna bobina de filamento en esta imagen")
                }
                return PhotoExtractionResult(normalized, "gemini", model)
            }

            val apiMsg = data.optJSONObject("error")?.optString("message", "")?.ifEmpty { "HTTP $status" } ?: "HTTP $status"
            lastError = IllegalStateException("Error Gemini ($model): $apiMsg")

            if (status == 401 || status == 403) {
                throw IllegalStateException("Clave de API de Gemini rechazada ($apiMsg)")
            }

            if ((status == 404 || status == 400) && !discoveredTried) {
                discoveredTried = true
                try {
                    addUnique(verifyGeminiKey(apiKey))
                } catch (_: Exception) {
                }
            }

            if (status == 429) {
                for (lite in LITE_FALLBACK_MODELS) addUnique(lite)
            }
        }

        throw lastError ?: IllegalStateException("No se pudo analizar la imagen con Gemini")
    }

    fun normalizeBulkItems(rawArray: JSONArray): JSONArray {
        return normalizeAndExpandSpools(rawArray)
    }

    private fun httpJsonRequest(
        urlStr: String,
        method: String,
        jsonBody: String?,
        connectTimeoutMs: Int,
        readTimeoutMs: Int
    ): Pair<Int, JSONObject> {
        val conn = (URL(urlStr).openConnection() as HttpsURLConnection).apply {
            requestMethod = method
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            setRequestProperty("Accept", "application/json")
            if (jsonBody != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }

        return try {
            if (jsonBody != null) {
                conn.outputStream.use { os ->
                    os.write(jsonBody.toByteArray(Charsets.UTF_8))
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val raw = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val obj = try {
                if (raw.trim().startsWith("{")) JSONObject(raw) else JSONObject().put("rawText", raw)
            } catch (_: Exception) {
                JSONObject().put("rawText", raw)
            }
            code to obj
        } finally {
            conn.disconnect()
        }
    }

    private fun pickBestFlashModel(models: JSONArray?): String? {
        if (models == null) return null
        val usable = mutableListOf<String>()
        for (i in 0 until models.length()) {
            val m = models.optJSONObject(i) ?: continue
            val name = m.optString("name", "").removePrefix("models/")
            val methods = m.optJSONArray("supportedGenerationMethods") ?: continue
            var supportsGen = false
            for (j in 0 until methods.length()) {
                if (methods.optString(j) == "generateContent") {
                    supportsGen = true
                    break
                }
            }
            if (!supportsGen) continue
            if (!name.contains("flash", ignoreCase = true)) continue
            if (Regex("(tts|image|audio|embedding|thinking-exp)", RegexOption.IGNORE_CASE).containsMatchIn(name)) continue
            usable.add(name)
        }
        if (usable.isEmpty()) return null
        for (preferred in PREFERRED_FLASH_MODELS) {
            if (usable.contains(preferred)) return preferred
        }
        return usable.firstOrNull { !it.contains("lite", ignoreCase = true) } ?: usable.first()
    }

    private fun parseGeminiResponseJson(respData: JSONObject): JSONArray {
        val candidates = respData.optJSONArray("candidates")
            ?: throw IllegalStateException("Gemini no devolvió resultados para esta imagen")
        if (candidates.length() == 0) {
            throw IllegalStateException("Gemini no devolvió resultados para esta imagen")
        }
        val parts = candidates.optJSONObject(0)
            ?.optJSONObject("content")
            ?.optJSONArray("parts")
            ?: JSONArray()

        val sb = StringBuilder()
        for (i in 0 until parts.length()) {
            val t = parts.optJSONObject(i)?.optString("text", "") ?: ""
            if (t.isNotEmpty()) sb.append(t).append('\n')
        }
        var text = sb.toString().trim()
        if (text.isEmpty()) {
            throw IllegalStateException("Respuesta vacía de Gemini")
        }

        text = text.replace(Regex("^```(?:json)?\\s*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*```$"), "")
            .trim()

        return try {
            when {
                text.startsWith("[") -> JSONArray(text)
                text.startsWith("{") -> {
                    val obj = JSONObject(text)
                    obj.optJSONArray("spools") ?: obj.optJSONArray("filaments") ?: JSONArray()
                }
                else -> {
                    val objMatch = Regex("\\{[\\s\\S]*\\}").find(text)?.value
                    val arrMatch = Regex("\\[[\\s\\S]*\\]").find(text)?.value
                    when {
                        objMatch != null -> {
                            val obj = JSONObject(objMatch)
                            obj.optJSONArray("spools") ?: obj.optJSONArray("filaments") ?: JSONArray()
                        }
                        arrMatch != null -> JSONArray(arrMatch)
                        else -> JSONArray()
                    }
                }
            }
        } catch (_: Exception) {
            throw IllegalStateException("No se pudo interpretar el JSON devuelto por Gemini")
        }
    }

    private fun stripAccents(str: String): String {
        val norm = Normalizer.normalize(str, Normalizer.Form.NFD)
        return norm.replace(Regex("[\\u0300-\\u036f]"), "")
    }

    private fun toTitleCaseEs(str: String): String {
        val words = str.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        return words.mapIndexed { idx, word ->
            when {
                Regex("^(PLA\\+?$|PETG|TPU|TPE|ABS|ASA|PA|PC|PVA|CF|UV|RGB|DARK)$", RegexOption.IGNORE_CASE).matches(word) -> {
                    if (word.equals("dark", ignoreCase = true)) "Dark" else word.uppercase(Locale.ROOT)
                }
                idx > 0 && LOWER_WORDS.contains(word.lowercase(Locale.ROOT)) -> word.lowercase(Locale.ROOT)
                else -> {
                    val lower = word.lowercase(Locale.ROOT)
                    lower.replaceFirstChar { it.titlecase(Locale("es", "ES")) }
                }
            }
        }.joinToString(" ")
    }

    private fun cleanColorName(raw: String): String {
        var s = raw.trim()
        if (s.isEmpty()) return ""
        s = s.replace(Regex("^color\\s*:\\s*", RegexOption.IGNORE_CASE), "").trim()
        s = s.replace(Regex("^#?\\d{1,4}\\s*[-–:.]?\\s*"), "").trim()
        s = s.replace(Regex("[,\\s]+\\d+(?:[.,]\\d+)?\\s*(?:g|gr|gramos|kg|mm)\\b.*$", RegexOption.IGNORE_CASE), "").trim()
        s = s.replace(Regex("\\s*[×x]\\s*\\d+\\s*$", RegexOption.IGNORE_CASE), "").trim()
        if (s.isEmpty()) return ""

        val hasLower = Regex("[a-záéíóúüñ]").containsMatchIn(s)
        val hasUpper = Regex("[A-ZÁÉÍÓÚÜÑ]").containsMatchIn(s)
        return if (!hasLower && hasUpper) {
            toTitleCaseEs(s)
        } else {
            s.replaceFirstChar { it.titlecase(Locale("es", "ES")) }
        }
    }

    private fun findCatalogColor(text: String): Pair<String, String>? {
        val norm = stripAccents(text).lowercase(Locale.ROOT)
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (norm.isEmpty()) return null
        for ((keys, hex) in COLOR_CATALOG) {
            for (key in keys) {
                val pattern = "(^|\\s)" + key.replace(Regex("\\s+"), "\\s+") + "(\\s|$)"
                if (Regex(pattern, RegexOption.IGNORE_CASE).containsMatchIn(norm)) {
                    return hex to key
                }
            }
        }
        return null
    }

    private fun resolveColorHex(colorName: String, suggestedHex: String, fallbackText: String): String {
        val trimmedSug = suggestedHex.trim()
        val cleanSug = when {
            Regex("^#[0-9a-fA-F]{6}$").matches(trimmedSug) -> trimmedSug.lowercase(Locale.ROOT)
            Regex("^[0-9a-fA-F]{6}$").matches(trimmedSug) -> "#" + trimmedSug.lowercase(Locale.ROOT)
            else -> null
        }

        val match = findCatalogColor("$colorName $fallbackText")
        if (match != null) {
            val normColor = stripAccents("$colorName $fallbackText").lowercase(Locale.ROOT)
            val isBlue = BLUE_KEYS.any { normColor.contains(it) }
            if (cleanSug == null || (cleanSug == "#38bdf8" && !isBlue)) {
                return match.first
            }
            if (cleanSug == "#000000" && match.first != "#1e293b") {
                return match.first
            }
            return cleanSug
        }
        return cleanSug ?: "#38bdf8"
    }

    private fun hasExplicitMaterial(text: String): Boolean {
        return Regex("\\b(pla\\+?|pla\\s*plus|pla\\s*pro|petg|tpu|tpe|abs|asa|nylon|pa-cf|pva|hips)\\b", RegexOption.IGNORE_CASE)
            .containsMatchIn(text)
    }

    private fun normalizeMaterial(rawMaterial: String, contextText: String): String {
        val combined = "$rawMaterial $contextText".trim()
        return when {
            Regex("(?:\\bpla\\s*\\+(?!\\w)|\\bpla\\s*plus\\b|\\bpla\\s*pro\\b|\\bhyper\\s*pla\\b|\\bpla\\s*hs\\+?(?!\\w)|\\bpla\\s*high\\s*speed\\+?(?!\\w))", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "PLA+"
            Regex("\\bpetg\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "PETG"
            Regex("\\b(tpu|tpe)\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "TPU"
            Regex("\\babs\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "ABS"
            Regex("\\basa\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "ASA"
            Regex("\\bpla\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "PLA"
            Regex("\\b(pa|nylon|pc|pva|hips|pet-cf|pa-cf)\\b", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "Otro"
            else -> when (rawMaterial.trim().uppercase(Locale.ROOT)) {
                "PLA", "PLA+", "PETG", "TPU", "ABS", "ASA" -> rawMaterial.trim().uppercase(Locale.ROOT)
                "OTRO" -> "Otro"
                else -> "PLA"
            }
        }
    }

    private fun isGenericPlaceholderSpool(raw: JSONObject): Boolean {
        if (raw.optBoolean("isFilament", true) == false) return true
        val name = raw.optString("name", "").trim()
        val colorName = raw.optString("colorName", "").trim()
        val materialRaw = raw.optString("material", "").trim()
        val notes = raw.optString("notes", "").trim()
        val combined = "$name $colorName $materialRaw $notes".trim()
        val norm = stripAccents(combined).lowercase(Locale.ROOT)
        if (norm.isEmpty()) return true

        if (Regex("^(producto|total|subtotal|envio|gastos de envio|iva|impuestos|descuento|resumen|pedido)$", RegexOption.IGNORE_CASE).matches(norm)) {
            return true
        }
        if (!hasExplicitMaterial(combined) &&
            Regex("\\b(boquilla|nozzle|cama|build\\s*plate|pei|impresora|secador|dryer|caja|kit\\s+herramienta|lubricante|grasa|cortador|espátula|espatula)\\b", RegexOption.IGNORE_CASE).containsMatchIn(norm)
        ) {
            return true
        }

        val cleanNameNoWeights = stripAccents(name).lowercase(Locale.ROOT)
            .replace(Regex("\\b\\d+(?:[.,]\\d+)?\\s*(?:g|gr|gramos|kg|mm)\\b", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("[×x]\\s*\\d+", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\d+[.,]\\d+\\s*€"), " ")
            .replace(Regex("(?:^|\\s)[×x](?=\\s|$)", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("[^a-z\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (Regex("^(bobina|bobinas|spool|spools|empty spool|reusable spool|carrete|carrete vacio|regalo|muestra)$", RegexOption.IGNORE_CASE).matches(cleanNameNoWeights) &&
            !hasExplicitMaterial("$name $notes") &&
            cleanColorName(colorName).isEmpty()
        ) {
            return true
        }
        return false
    }

    private fun parseGrams(rawObj: JSONObject, key: String, fallback: Int): Int {
        if (!rawObj.has(key) || rawObj.isNull(key)) return fallback
        val numVal = rawObj.optDouble(key, Double.NaN)
        if (!numVal.isNaN()) {
            if (numVal > 0 && numVal <= 10) return Math.round(numVal * 1000).toInt()
            if (numVal >= 50 && numVal <= 10000) return Math.round(numVal).toInt()
        }
        val str = rawObj.optString(key, "").trim()
        if (str.isNotEmpty()) {
            val kg = Regex("(\\d+(?:[.,]\\d+)?)\\s*kg\\b", RegexOption.IGNORE_CASE).find(str)
            if (kg != null) {
                val g = Math.round(kg.groupValues[1].replace(',', '.').toDouble() * 1000).toInt()
                if (g in 50..10000) return g
            }
            val gMatch = Regex("(\\d+(?:[.,]\\d+)?)\\s*(?:g|gr|gramos)\\b", RegexOption.IGNORE_CASE).find(str)
            if (gMatch != null) {
                val g = Math.round(gMatch.groupValues[1].replace(',', '.').toDouble()).toInt()
                if (g in 50..10000) return g
            }
        }
        return fallback
    }

    private fun extractFinishLabel(text: String): String {
        val finishes = mutableListOf<String>()
        if (Regex("\\bsatinado\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Satinado")
        if (Regex("\\bglitter\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Glitter")
        if (Regex("\\b(silk|seda)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Silk")
        if (Regex("\\b(mate|matte)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Mate")
        if (Regex("\\btricolor\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Tricolor")
        if (Regex("\\b(arcoiris|arco\\s*iris|rainbow)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Arcoiris")
        if (Regex("\\b(high\\s*speed|rapido|rapid|hyper)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("High Speed")
        if (Regex("\\b(madera|wood)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("Madera")
        if (Regex("\\b(cf|carbon\\s*fiber|fibra\\s*de\\s*carbono)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) finishes.add("CF")
        return finishes.joinToString(" ")
    }

    private fun buildDisplayName(rawName: String, material: String, colorName: String, finish: String): String {
        var name = rawName.trim()
            .replace(Regex("^filamento\\s+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^bobina\\s+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*[×x]\\s*\\d+\\s*$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\b\\d+(?:[.,]\\d+)?\\s*(?:g|gr|gramos|kg)\\b", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\b1[.,]75\\s*mm\\b", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\b2[.,]85\\s*mm\\b", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\b\\d{1,4}\\s*[-–:.]?\\s*(?=[A-ZÁÉÍÓÚÜÑ])"), "")
            .replace(Regex("\\([^)]*\\)"), "")
            .replace(Regex("\\s*[-–,]+\\s*"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (name.isNotEmpty()) {
            name = name.split(Regex("\\s+")).mapIndexed { idx, w ->
                when {
                    Regex("^(PLA\\+?$|PETG|TPU|TPE|ABS|ASA|PA|PC|PVA|CF|UV|RGB)$", RegexOption.IGNORE_CASE).matches(w) -> w.uppercase(Locale.ROOT)
                    !Regex("[a-záéíóúüñ]").containsMatchIn(w) && Regex("[A-ZÁÉÍÓÚÜÑ]{2,}").containsMatchIn(w) -> toTitleCaseEs(w)
                    idx == 0 -> w.replaceFirstChar { it.titlecase(Locale("es", "ES")) }
                    else -> w
                }
            }.joinToString(" ")
            name = name.replace(Regex("\\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ+]+)\\s+\\1\\b", RegexOption.IGNORE_CASE), "$1").trim()
        }

        if (name.isEmpty() || Regex("^(PLA\\+?$|PETG|TPU|ABS|ASA)$", RegexOption.IGNORE_CASE).matches(name)) {
            val parts = mutableListOf(material)
            if (finish.isNotEmpty() && !name.contains(finish, ignoreCase = true)) {
                parts.add(finish)
            }
            if (colorName.isNotEmpty()) {
                parts.add(colorName)
            }
            return parts.filter { it.isNotEmpty() }.joinToString(" ").trim()
        }

        if (colorName.isNotEmpty() && !stripAccents(name).lowercase(Locale.ROOT).contains(stripAccents(colorName).lowercase(Locale.ROOT))) {
            name = "$name $colorName"
        }
        return name.replace(Regex("\\s+"), " ").trim()
    }

    private fun normalizeAndExpandSpools(rawItems: JSONArray): JSONArray {
        val result = JSONArray()
        for (i in 0 until rawItems.length()) {
            val raw = rawItems.optJSONObject(i) ?: continue
            if (isGenericPlaceholderSpool(raw)) continue

            val rawName = raw.optString("name", "").trim()
            val rawNotes = raw.optString("notes", "").trim()
            val rawMaterial = raw.optString("material", "").trim()
            val rawColorName = raw.optString("colorName", "").trim()
            val context = "$rawName $rawMaterial $rawColorName $rawNotes"

            val material = normalizeMaterial(rawMaterial, context)
            var colorName = cleanColorName(rawColorName)
            if (colorName.isEmpty()) {
                val hit = findCatalogColor("$rawName $rawNotes")
                if (hit != null) {
                    colorName = toTitleCaseEs(hit.second)
                }
            }

            val colorHex = resolveColorHex(colorName, raw.optString("colorHex", ""), "$rawName $rawNotes")
            val gramsInitial = when {
                raw.has("gramsInitial") -> parseGrams(raw, "gramsInitial", 1000)
                raw.has("grams") -> parseGrams(raw, "grams", 1000)
                else -> parseGrams(raw, "weight", 1000)
            }
            val gramsRemaining = if (raw.has("gramsRemaining") && !raw.isNull("gramsRemaining")) {
                parseGrams(raw, "gramsRemaining", gramsInitial).coerceIn(0, 10000)
            } else {
                gramsInitial
            }

            val finish = extractFinishLabel("$rawName $rawNotes")
            val name = buildDisplayName(rawName, material, colorName, finish)
            if (name.isEmpty()) continue

            val notes = rawNotes.ifEmpty { finish }
            val qty = raw.optInt("quantity", 1).coerceIn(1, 25)

            for (q in 0 until qty) {
                result.put(JSONObject().apply {
                    put("name", name)
                    put("material", material)
                    put("colorHex", colorHex)
                    put("colorName", colorName)
                    put("gramsInitial", gramsInitial)
                    put("gramsRemaining", gramsRemaining)
                    put("inPrinter", false)
                    put("slot", JSONObject.NULL)
                    put("notes", notes)
                })
            }
        }
        return result
    }
}
