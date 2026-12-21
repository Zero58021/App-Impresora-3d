package com.kobras1.monitor

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

class FilamentStore(
    private val file: File,
    private val onChanged: () -> Unit
) {
    private val validSlots = setOf("main", "1", "2", "3", "4")
    private val slotOrder = mapOf("main" to 0, "1" to 1, "2" to 2, "3" to 3, "4" to 4)
    private val lock = Any()
    private val items = mutableListOf<JSONObject>()

    init {
        load()
    }

    private fun load() {
        synchronized(lock) {
            items.clear()
            if (!file.exists()) return
            try {
                val arr = JSONArray(file.readText(Charsets.UTF_8))
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i)
                    if (obj != null) items.add(obj)
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun save() {
        val arr = JSONArray()
        for (item in items) {
            arr.put(item)
        }
        file.writeText(arr.toString(2) + "\n", Charsets.UTF_8)
    }

    private fun normalizeHex(raw: String?): String {
        val s = (raw ?: "").trim()
        if (Regex("^#[0-9a-fA-F]{6}$").matches(s)) return s.lowercase()
        if (Regex("^[0-9a-fA-F]{6}$").matches(s)) return "#" + s.lowercase()
        return "#38bdf8"
    }

    private fun normalizeSlot(inPrinter: Boolean, slot: String?): String? {
        if (!inPrinter) return null
        val s = (slot ?: "main").trim()
        return if (validSlots.contains(s)) s else "main"
    }

    private fun clearSlotOccupant(slot: String?, exceptId: String?) {
        if (slot == null) return
        val now = System.currentTimeMillis()
        for (item in items) {
            if (item.optString("id") != exceptId &&
                item.optBoolean("inPrinter", false) &&
                item.optString("slot") == slot
            ) {
                item.put("inPrinter", false)
                item.put("slot", JSONObject.NULL)
                item.put("updatedAt", now)
            }
        }
    }

    fun listJson(): JSONArray {
        val sorted = synchronized(lock) {
            items.map { JSONObject(it.toString()) }.sortedWith(Comparator { a, b ->
                val aIn = a.optBoolean("inPrinter", false)
                val bIn = b.optBoolean("inPrinter", false)
                if (aIn != bIn) return@Comparator if (aIn) -1 else 1
                if (aIn && bIn) {
                    val sa = slotOrder[a.optString("slot")] ?: 99
                    val sb = slotOrder[b.optString("slot")] ?: 99
                    if (sa != sb) return@Comparator sa - sb
                }
                b.optLong("updatedAt", 0L).compareTo(a.optLong("updatedAt", 0L))
            })
        }
        val arr = JSONArray()
        for (obj in sorted) arr.put(obj)
        return arr
    }

    fun create(data: JSONObject): JSONObject {
        val name = data.optString("name", "").trim()
        require(name.isNotEmpty()) { "El nombre del filamento es obligatorio" }

        val gramsInitial = maxOf(1, data.optInt("gramsInitial", 1000))
        val gramsRemaining = if (data.has("gramsRemaining") && !data.isNull("gramsRemaining")) {
            maxOf(0, data.optInt("gramsRemaining", gramsInitial))
        } else {
            gramsInitial
        }
        val inPrinter = data.optBoolean("inPrinter", false)
        val slot = normalizeSlot(inPrinter, if (data.isNull("slot")) null else data.optString("slot", "main"))

        val item = JSONObject().apply {
            put("id", UUID.randomUUID().toString())
            put("name", name)
            put("material", data.optString("material", "PLA").trim().ifEmpty { "PLA" })
            put("colorHex", normalizeHex(data.optString("colorHex", "#38bdf8")))
            put("colorName", data.optString("colorName", "").trim())
            put("gramsRemaining", gramsRemaining)
            put("gramsInitial", gramsInitial)
            put("inPrinter", inPrinter)
            put("slot", slot ?: JSONObject.NULL)
            put("notes", data.optString("notes", "").trim())
            put("updatedAt", System.currentTimeMillis())
        }

        synchronized(lock) {
            if (inPrinter && slot != null) {
                clearSlotOccupant(slot, item.getString("id"))
            }
            items.add(item)
            save()
        }
        onChanged()
        return JSONObject(item.toString())
    }

    fun createMany(dataArray: JSONArray): JSONArray {
        val created = JSONArray()
        if (dataArray.length() == 0) return created

        val validList = mutableListOf<JSONObject>()
        for (i in 0 until dataArray.length()) {
            val obj = dataArray.optJSONObject(i) ?: continue
            if (obj.optString("name", "").trim().isNotEmpty()) {
                validList.add(obj)
            }
        }
        if (validList.isEmpty()) return created

        val baseNow = System.currentTimeMillis()
        synchronized(lock) {
            val total = validList.size
            for (i in 0 until total) {
                val data = validList[i]
                val name = data.optString("name", "").trim()
                val gramsInitial = maxOf(1, data.optInt("gramsInitial", 1000))
                val gramsRemaining = if (data.has("gramsRemaining") && !data.isNull("gramsRemaining")) {
                    maxOf(0, data.optInt("gramsRemaining", gramsInitial))
                } else {
                    gramsInitial
                }
                val inPrinter = data.optBoolean("inPrinter", false)
                val slot = normalizeSlot(inPrinter, if (data.isNull("slot")) null else data.optString("slot", "main"))

                val item = JSONObject().apply {
                    put("id", UUID.randomUUID().toString())
                    put("name", name)
                    put("material", data.optString("material", "PLA").trim().ifEmpty { "PLA" })
                    put("colorHex", normalizeHex(data.optString("colorHex", "#38bdf8")))
                    put("colorName", data.optString("colorName", "").trim())
                    put("gramsRemaining", gramsRemaining)
                    put("gramsInitial", gramsInitial)
                    put("inPrinter", inPrinter)
                    put("slot", slot ?: JSONObject.NULL)
                    put("notes", data.optString("notes", "").trim())
                    put("updatedAt", baseNow + (total - i))
                }

                if (inPrinter && slot != null) {
                    clearSlotOccupant(slot, item.getString("id"))
                }
                items.add(item)
                created.put(JSONObject(item.toString()))
            }
            save()
        }
        onChanged()
        return created
    }

    fun removeMany(idsArray: JSONArray): Int {
        if (idsArray.length() == 0) return 0
        val idSet = HashSet<String>()
        for (i in 0 until idsArray.length()) {
            val id = idsArray.optString(i, "").trim()
            if (id.isNotEmpty()) idSet.add(id)
        }
        if (idSet.isEmpty()) return 0

        var removed = 0
        synchronized(lock) {
            val it = items.iterator()
            while (it.hasNext()) {
                if (idSet.contains(it.next().optString("id"))) {
                    it.remove()
                    removed++
                }
            }
            if (removed > 0) {
                save()
            }
        }
        if (removed > 0) {
            onChanged()
        }
        return removed
    }

    fun update(id: String, patch: JSONObject): JSONObject {
        val updated: JSONObject
        synchronized(lock) {
            val item = items.firstOrNull { it.optString("id") == id }
                ?: throw IllegalArgumentException("Bobina no encontrada")

            if (patch.has("name") && !patch.isNull("name")) {
                val n = patch.optString("name", "").trim()
                require(n.isNotEmpty()) { "El nombre del filamento es obligatorio" }
                item.put("name", n)
            }
            if (patch.has("material") && !patch.isNull("material")) {
                item.put("material", patch.optString("material", "PLA").trim().ifEmpty { "PLA" })
            }
            if (patch.has("colorHex") && !patch.isNull("colorHex")) {
                item.put("colorHex", normalizeHex(patch.optString("colorHex")))
            }
            if (patch.has("colorName") && !patch.isNull("colorName")) {
                item.put("colorName", patch.optString("colorName", "").trim())
            }
            if (patch.has("gramsInitial") && !patch.isNull("gramsInitial")) {
                item.put("gramsInitial", maxOf(1, patch.optInt("gramsInitial", 1000)))
            }
            if (patch.has("gramsRemaining") && !patch.isNull("gramsRemaining")) {
                item.put("gramsRemaining", maxOf(0, patch.optInt("gramsRemaining", 0)))
            }
            if (patch.has("deltaGrams") && !patch.isNull("deltaGrams")) {
                val cur = item.optInt("gramsRemaining", 0)
                val delta = patch.optInt("deltaGrams", 0)
                item.put("gramsRemaining", maxOf(0, cur + delta))
            }
            if (patch.has("notes") && !patch.isNull("notes")) {
                item.put("notes", patch.optString("notes", "").trim())
            }

            if (patch.has("inPrinter") || patch.has("slot")) {
                val nextIn = if (patch.has("inPrinter")) patch.optBoolean("inPrinter", false) else item.optBoolean("inPrinter", false)
                val rawSlot = when {
                    patch.has("slot") && patch.isNull("slot") -> null
                    patch.has("slot") -> patch.optString("slot")
                    item.isNull("slot") -> null
                    else -> item.optString("slot")
                }
                val nextSlot = normalizeSlot(nextIn, rawSlot)
                item.put("inPrinter", nextIn)
                item.put("slot", nextSlot ?: JSONObject.NULL)
                if (nextIn && nextSlot != null) {
                    clearSlotOccupant(nextSlot, id)
                }
            }

            item.put("updatedAt", System.currentTimeMillis())
            save()
            updated = JSONObject(item.toString())
        }
        onChanged()
        return updated
    }

    fun remove(id: String) {
        synchronized(lock) {
            val removed = items.removeAll { it.optString("id") == id }
            if (!removed) throw IllegalArgumentException("Bobina no encontrada")
            save()
        }
        onChanged()
    }
}
