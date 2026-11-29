export interface PeriodoIdentificable {
  id?: number | null;
  nombre?: string | null;
}

export function esPeriodoSemestreIOculto(
  periodo?: PeriodoIdentificable | null,
): boolean {
  if (!periodo) return false;
  const nombre_norm = (periodo.nombre || '').trim().toLowerCase();
  if (
    nombre_norm.includes('semestre ii') ||
    nombre_norm.includes('2/2026') ||
    nombre_norm.includes('ii-2026')
  ) {
    return false;
  }
  return (
    periodo.id === 1 ||
    /\bsemestre\s*(i|1)\b/.test(nombre_norm) ||
    nombre_norm.includes('1/2026') ||
    nombre_norm.includes('2026-1') ||
    nombre_norm === 'i-2026'
  );
}
