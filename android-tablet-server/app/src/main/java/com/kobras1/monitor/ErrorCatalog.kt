package com.kobras1.monitor

object ErrorCatalog {
    data class ResolvedError(
        val isUserAction: Boolean,
        val code: String = "",
        val severity: String = "error",
        val title: String = "",
        val hint: String = "",
        val rawMsg: String = ""
    )

    private data class Def(val severity: String, val title: String, val hint: String)

    private val userActionCodes = setOf("10401", "10601")

    private val defs = mapOf(
        "10107" to Def("error", "Filamento agotado o roto", "El sensor detectó falta o rotura de filamento. Carga filamento nuevo y pulsa Reanudar."),
        "10403" to Def("error", "Filamento agotado o roto", "El sensor detectó falta o rotura de filamento. Carga filamento nuevo y pulsa Reanudar."),
        "11503" to Def("error", "Error de conexión con ACE Pro", "Revisa el cable de comunicación y alimentación del módulo multicolor ACE Pro."),
        "4001" to Def("error", "Error de conexión con ACE Pro", "Revisa el cable de comunicación y alimentación del módulo multicolor ACE Pro."),
        "11504" to Def("error", "Filamento inesperado en el cabezal", "Hay restos de filamento en el extrusor o desajuste con el ACE Pro. Retira el filamento obstruido y recarga."),
        "11511" to Def("error", "Extrusión anormal / posible atasco", "El filamento no fluye bien por la boquilla. Comprueba si hay obstrucción en el hotend."),
        "11512" to Def("error", "Fallo al retraer filamento", "No se pudo retirar el filamento. Revisa el tubo PTFE, el cortador y el ACE Pro."),
        "11518" to Def("error", "Atasco de filamento detectado", "El cabezal o el buffer del ACE Pro detectó bloqueo al alimentar filamento. Revisa la boquilla, los tubos PTFE y que la bobina no esté enredada."),
        "11520" to Def("error", "Anomalía de filamento en ACE Pro", "Revisa la posición de las bobinas y los tubos PTFE en el ACE Pro."),
        "11521" to Def("error", "Bobina bloqueada o enredada en ACE Pro", "El motor del ACE Pro detectó resistencia excesiva. Desenreda la bobina."),
        "11529" to Def("error", "Error de sensor térmico (NTC) en ACE Pro", "Anomalía de temperatura en el módulo de secado ACE Pro."),
        "10118" to Def("error", "Fallo de origen de ejes (Homing X)", "Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada."),
        "10119" to Def("error", "Fallo de origen de ejes (Homing Y)", "Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada."),
        "10120" to Def("error", "Fallo de origen de ejes (Homing Z)", "Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada."),
        "10130" to Def("error", "Fallo de origen de ejes (Homing Z)", "Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada."),
        "10121" to Def("error", "Calentamiento anormal en la cama caliente", "La cama no alcanza la temperatura esperada. Revisa conexiones y alimentación."),
        "10122" to Def("error", "Calentamiento anormal en la boquilla", "El hotend no calienta correctamente. Revisa el conector del cabezal y el cartucho calefactor."),
        "10123" to Def("error", "Error en sensor de temperatura de cama (NTC)", "Lectura térmica anormal en cama o boquilla. Revisa el cableado del termistor."),
        "10124" to Def("error", "Error en sensor de temperatura de boquilla (NTC)", "Lectura térmica anormal en cama o boquilla. Revisa el cableado del termistor."),
        "11534" to Def("error", "Error en nivelación automática", "Limpia restos de plástico en la boquilla, coloca bien la placa PEI y reintenta."),
        "11407" to Def("error", "Error de comunicación interna (MCU)", "Comprueba el cable principal del cabezal y reinicia la impresora."),
        "11412" to Def("error", "Error de comunicación interna (MCU)", "Comprueba el cable principal del cabezal y reinicia la impresora."),
        "10101" to Def("warning", "Ya existe una impresión activa", "Cancela o termina el trabajo actual en la pantalla antes de iniciar otro."),
        "10105" to Def("error", "Error al descargar o abrir archivo", "Libera espacio borrando archivos antiguos en la pantalla de la impresora."),
        "10106" to Def("error", "Memoria insuficiente en la impresora", "Libera espacio borrando archivos antiguos en la pantalla de la impresora."),
        "10803" to Def("warning", "Trabajo cancelado por el sistema", "Comprueba el estado de la impresora en su pantalla táctil."),
        "10804" to Def("error", "Error al leer memoria USB", "Vuelve a conectar la unidad USB.")
    )

    fun resolve(rawCode: String?, rawMsg: String?, slotIndex: Int? = null): ResolvedError {
        val codeStr = rawCode?.trim().orEmpty()
        if (codeStr in userActionCodes) {
            return ResolvedError(isUserAction = true)
        }

        val slotSuffix = if (slotIndex != null && slotIndex >= 0) " (Ranura ACE ${slotIndex + 1})" else ""
        val cleanMsg = rawMsg?.trim().orEmpty()

        val def = defs[codeStr]
        if (def != null) {
            return ResolvedError(
                isUserAction = false,
                code = codeStr,
                severity = def.severity,
                title = def.title + slotSuffix,
                hint = def.hint,
                rawMsg = cleanMsg
            )
        }

        val lower = cleanMsg.lowercase()
        return when {
            Regex("clog|stuck|jam|tangle|block").containsMatchIn(lower) -> ResolvedError(
                isUserAction = false,
                code = codeStr.ifEmpty { "FIL" },
                severity = "error",
                title = "Atasco o bloqueo de filamento$slotSuffix",
                hint = "Revisa el filamento en el cabezal, los tubos PTFE y la bobina en el ACE Pro.",
                rawMsg = cleanMsg
            )
            Regex("filament|runout|broken|feed|spool").containsMatchIn(lower) -> ResolvedError(
                isUserAction = false,
                code = codeStr.ifEmpty { "FIL" },
                severity = "error",
                title = "Problema con el filamento$slotSuffix",
                hint = "Comprueba la carga de filamento, el sensor y las ranuras del ACE Pro.",
                rawMsg = cleanMsg
            )
            Regex("spaghetti|foreign|fod|ai").containsMatchIn(lower) -> ResolvedError(
                isUserAction = false,
                code = codeStr.ifEmpty { "IA" },
                severity = "warning",
                title = "Posible fallo detectado por cámara IA",
                hint = "Revisa la cámara o la pieza en la cama antes de reanudar.",
                rawMsg = cleanMsg
            )
            Regex("temp|heat|ntc|thermal|hotbed|nozzle").containsMatchIn(lower) -> ResolvedError(
                isUserAction = false,
                code = codeStr.ifEmpty { "TEMP" },
                severity = "error",
                title = "Anomalía de temperatura detectada",
                hint = "Revisa las temperaturas de boquilla/cama y las conexiones del termistor.",
                rawMsg = cleanMsg
            )
            else -> {
                val hasNumCode = codeStr.isNotEmpty() && codeStr != "0" && codeStr != "200"
                val title = if (hasNumCode) {
                    "Error en la impresora (Código $codeStr)$slotSuffix"
                } else {
                    "Aviso o error en la impresora$slotSuffix"
                }
                val hint = if (cleanMsg.isNotEmpty()) {
                    "Mensaje de la impresora: $cleanMsg. Revisa la pantalla táctil."
                } else {
                    "Revisa el mensaje mostrado en la pantalla táctil de la impresora."
                }
                ResolvedError(
                    isUserAction = false,
                    code = if (hasNumCode) codeStr else "AVISO",
                    severity = "error",
                    title = title,
                    hint = hint,
                    rawMsg = cleanMsg
                )
            }
        }
    }
}
