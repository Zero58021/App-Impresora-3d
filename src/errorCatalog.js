const USER_ACTION_CODES = new Set(['10401', '10601']);

const ERROR_DEFINITIONS = {
  '10107': {
    severity: 'error',
    title: 'Filamento agotado o roto',
    hint: 'El sensor detectó falta o rotura de filamento. Carga filamento nuevo y pulsa Reanudar.'
  },
  '10403': {
    severity: 'error',
    title: 'Filamento agotado o roto',
    hint: 'El sensor detectó falta o rotura de filamento. Carga filamento nuevo y pulsa Reanudar.'
  },
  '11503': {
    severity: 'error',
    title: 'Error de conexión con ACE Pro',
    hint: 'Revisa el cable de comunicación y alimentación del módulo multicolor ACE Pro.'
  },
  '4001': {
    severity: 'error',
    title: 'Error de conexión con ACE Pro',
    hint: 'Revisa el cable de comunicación y alimentación del módulo multicolor ACE Pro.'
  },
  '11504': {
    severity: 'error',
    title: 'Filamento inesperado en el cabezal',
    hint: 'Hay restos de filamento en el extrusor o desajuste con el ACE Pro. Retira el filamento obstruido y recarga.'
  },
  '11511': {
    severity: 'error',
    title: 'Extrusión anormal / posible atasco',
    hint: 'El filamento no fluye bien por la boquilla. Comprueba si hay obstrucción en el hotend.'
  },
  '11512': {
    severity: 'error',
    title: 'Fallo al retraer filamento',
    hint: 'No se pudo retirar el filamento. Revisa el tubo PTFE, el cortador y el ACE Pro.'
  },
  '11518': {
    severity: 'error',
    title: 'Atasco de filamento detectado',
    hint: 'El cabezal o el buffer del ACE Pro detectó bloqueo al alimentar filamento. Revisa la boquilla, los tubos PTFE y que la bobina no esté enredada.'
  },
  '11520': {
    severity: 'error',
    title: 'Anomalía de filamento en ACE Pro',
    hint: 'Revisa la posición de las bobinas y los tubos PTFE en el ACE Pro.'
  },
  '11521': {
    severity: 'error',
    title: 'Bobina bloqueada o enredada en ACE Pro',
    hint: 'El motor del ACE Pro detectó resistencia excesiva. Desenreda la bobina.'
  },
  '11529': {
    severity: 'error',
    title: 'Error de sensor térmico (NTC) en ACE Pro',
    hint: 'Anomalía de temperatura en el módulo de secado ACE Pro.'
  },
  '10118': {
    severity: 'error',
    title: 'Fallo de origen de ejes (Homing X)',
    hint: 'Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada.'
  },
  '10119': {
    severity: 'error',
    title: 'Fallo de origen de ejes (Homing Y)',
    hint: 'Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada.'
  },
  '10120': {
    severity: 'error',
    title: 'Fallo de origen de ejes (Homing Z)',
    hint: 'Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada.'
  },
  '10130': {
    severity: 'error',
    title: 'Fallo de origen de ejes (Homing Z)',
    hint: 'Comprueba que nada bloquee el movimiento del cabezal o la cama y que la tapa del cabezal esté bien cerrada.'
  },
  '10121': {
    severity: 'error',
    title: 'Calentamiento anormal en la cama caliente',
    hint: 'La cama no alcanza la temperatura esperada. Revisa conexiones y alimentación.'
  },
  '10122': {
    severity: 'error',
    title: 'Calentamiento anormal en la boquilla',
    hint: 'El hotend no calienta correctamente. Revisa el conector del cabezal y el cartucho calefactor.'
  },
  '10123': {
    severity: 'error',
    title: 'Error en sensor de temperatura de cama (NTC)',
    hint: 'Lectura térmica anormal en cama o boquilla. Revisa el cableado del termistor.'
  },
  '10124': {
    severity: 'error',
    title: 'Error en sensor de temperatura de boquilla (NTC)',
    hint: 'Lectura térmica anormal en cama o boquilla. Revisa el cableado del termistor.'
  },
  '11534': {
    severity: 'error',
    title: 'Error en nivelación automática',
    hint: 'Limpia restos de plástico en la boquilla, coloca bien la placa PEI y reintenta.'
  },
  '11407': {
    severity: 'error',
    title: 'Error de comunicación interna (MCU)',
    hint: 'Comprueba el cable principal del cabezal y reinicia la impresora.'
  },
  '11412': {
    severity: 'error',
    title: 'Error de comunicación interna (MCU)',
    hint: 'Comprueba el cable principal del cabezal y reinicia la impresora.'
  },
  '10101': {
    severity: 'warning',
    title: 'Ya existe una impresión activa',
    hint: 'Cancela o termina el trabajo actual en la pantalla antes de iniciar otro.'
  },
  '10105': {
    severity: 'error',
    title: 'Error al descargar o abrir archivo',
    hint: 'Libera espacio borrando archivos antiguos en la pantalla de la impresora.'
  },
  '10106': {
    severity: 'error',
    title: 'Memoria insuficiente en la impresora',
    hint: 'Libera espacio borrando archivos antiguos en la pantalla de la impresora.'
  },
  '10803': {
    severity: 'warning',
    title: 'Trabajo cancelado por el sistema',
    hint: 'Comprueba el estado de la impresora en su pantalla táctil.'
  },
  '10804': {
    severity: 'error',
    title: 'Error al leer memoria USB',
    hint: 'Vuelve a conectar la unidad USB.'
  }
};

function resolvePrinterError(rawCode, rawMsg = '', slotIndex = null) {
  const codeStr = rawCode !== null && rawCode !== undefined ? String(rawCode).trim() : '';
  if (USER_ACTION_CODES.has(codeStr)) {
    return { isUserAction: true };
  }

  const slotSuffix = Number.isInteger(slotIndex) && slotIndex >= 0
    ? ` (Ranura ACE ${slotIndex + 1})`
    : '';

  if (codeStr && ERROR_DEFINITIONS[codeStr]) {
    const def = ERROR_DEFINITIONS[codeStr];
    return {
      isUserAction: false,
      code: codeStr,
      severity: def.severity,
      title: def.title + slotSuffix,
      hint: def.hint,
      rawMsg: String(rawMsg || '').trim()
    };
  }

  const msgLower = String(rawMsg || '').toLowerCase();
  if (/clog|stuck|jam|tangle|block/.test(msgLower)) {
    return {
      isUserAction: false,
      code: codeStr || 'FIL',
      severity: 'error',
      title: `Atasco o bloqueo de filamento${slotSuffix}`,
      hint: 'Revisa el filamento en el cabezal, los tubos PTFE y la bobina en el ACE Pro.',
      rawMsg: String(rawMsg || '').trim()
    };
  }
  if (/filament|runout|broken|feed|spool/.test(msgLower)) {
    return {
      isUserAction: false,
      code: codeStr || 'FIL',
      severity: 'error',
      title: `Problema con el filamento${slotSuffix}`,
      hint: 'Comprueba la carga de filamento, el sensor y las ranuras del ACE Pro.',
      rawMsg: String(rawMsg || '').trim()
    };
  }
  if (/spaghetti|foreign|fod|ai/.test(msgLower)) {
    return {
      isUserAction: false,
      code: codeStr || 'IA',
      severity: 'warning',
      title: 'Posible fallo detectado por cámara IA',
      hint: 'Revisa la cámara o la pieza en la cama antes de reanudar.',
      rawMsg: String(rawMsg || '').trim()
    };
  }
  if (/temp|heat|ntc|thermal|hotbed|nozzle/.test(msgLower)) {
    return {
      isUserAction: false,
      code: codeStr || 'TEMP',
      severity: 'error',
      title: 'Anomalía de temperatura detectada',
      hint: 'Revisa las temperaturas de boquilla/cama y las conexiones del termistor.',
      rawMsg: String(rawMsg || '').trim()
    };
  }

  const fallbackCode = codeStr && codeStr !== '0' && codeStr !== '200' ? codeStr : 'AVISO';
  return {
    isUserAction: false,
    code: fallbackCode,
    severity: 'error',
    title: (codeStr && codeStr !== '0' && codeStr !== '200'
      ? `Error en la impresora (Código ${codeStr})`
      : 'Aviso o error en la impresora') + slotSuffix,
    hint: String(rawMsg || '').trim()
      ? `Mensaje de la impresora: ${String(rawMsg).trim()}. Revisa la pantalla táctil.`
      : 'Revisa el mensaje mostrado en la pantalla táctil de la impresora.',
    rawMsg: String(rawMsg || '').trim()
  };
}

module.exports = { resolvePrinterError, USER_ACTION_CODES };
