export function normalizarBloquesLugarPractica(valor: unknown): string[] | null {
  if (valor === null || valor === undefined) {
    return null;
  }

  const limpiarElementos = (lista: unknown[], profundidad = 0): string[] => {
    if (profundidad > 4) return [];
    const resultado: string[] = [];
    for (const item of lista) {
      if (item === null || item === undefined) continue;
      if (Array.isArray(item)) {
        resultado.push(...limpiarElementos(item, profundidad + 1));
        continue;
      }
      const texto = String(item).trim();
      if (!texto) continue;

      if (
        (texto.startsWith('[') && texto.endsWith(']')) ||
        (texto.startsWith('"') && texto.endsWith('"'))
      ) {
        try {
          const parseado = JSON.parse(texto);
          if (Array.isArray(parseado)) {
            resultado.push(...limpiarElementos(parseado, profundidad + 1));
            continue;
          }
          if (typeof parseado === 'string' && parseado.trim()) {
            const recortado = parseado.trim();
            if (recortado !== texto) {
              const anidado = normalizarBloquesLugarPractica(recortado);
              if (anidado && anidado.length > 0) {
                resultado.push(...anidado);
                continue;
              }
            }
            resultado.push(recortado);
            continue;
          }
        } catch {
          // Si no es JSON válido, limpiar delimitadores residuales
        }
      }

      const limpio = texto
        .replace(/^\[+|\]+$/g, '')
        .replace(/^"+|"+$/g, '')
        .trim();
      if (limpio) {
        resultado.push(limpio);
      }
    }
    return resultado;
  };

  if (Array.isArray(valor)) {
    if (valor.length === 0) return [];
    const unido = valor.map((v) => String(v ?? '')).join(',').trim();
    if (unido.startsWith('[') && unido.endsWith(']')) {
      try {
        const parseado = JSON.parse(unido);
        if (Array.isArray(parseado)) {
          return limpiarElementos(parseado);
        }
      } catch {
        // Continuar limpiando elemento por elemento
      }
    }
    return limpiarElementos(valor);
  }

  if (typeof valor === 'string') {
    const texto = valor.trim();
    if (!texto) return [];
    if (
      (texto.startsWith('[') && texto.endsWith(']')) ||
      (texto.startsWith('"') && texto.endsWith('"'))
    ) {
      try {
        const parseado = JSON.parse(texto);
        if (Array.isArray(parseado)) {
          return limpiarElementos(parseado);
        }
        if (typeof parseado === 'string' && parseado.trim() && parseado.trim() !== texto) {
          return normalizarBloquesLugarPractica(parseado.trim());
        }
      } catch {
        // Continuar separando por comas
      }
    }
    return limpiarElementos(texto.split(','));
  }

  return null;
}
