// Atributos de producto que distinguen variantes (la marca no cuenta para agrupar).
export const ATTRIBUTE_FIELDS = ['genericName', 'color', 'size', 'model', 'presentation'] as const;

/** Códigos del producto: siempre texto, nunca números. */
export const CODE_FIELDS = ['barcode', 'boxBarcode', 'factoryCode'] as const;

// Al dar de baja un producto, su código interno (único) se aparta con esta marca para que
// se pueda volver a registrar uno nuevo con el mismo código de barras sin "código ocupado".
const RETIRED = '~baja~';
export const retiredCode = (code: string, id: string) => `${originalCode(code)}${RETIRED}${id.slice(-8)}`;
export const originalCode = (code: string) => code.split(RETIRED)[0];

export const BARCODE_KINDS = ['unit', 'box'] as const;
export const MAX_EXTRA_BARCODES = 20;

/**
 * Valida la lista de códigos de barras adicionales ({ code, kind }). Quita repetidos y los que ya
 * son el código principal. Devuelve null si algo no es válido.
 */
export function parseExtraBarcodes(value: unknown, principal: (string | null | undefined)[] = []): { code: string; kind: 'unit' | 'box' }[] | null {
  if (!Array.isArray(value) || value.length > MAX_EXTRA_BARCODES) return null;
  const seen = new Set(principal.filter(Boolean).map((c) => String(c)));
  const out: { code: string; kind: 'unit' | 'box' }[] = [];
  for (const line of value) {
    const raw = typeof line?.code === 'string' ? line.code.replace(/\s+/g, ' ').trim() : '';
    if (!raw) continue; // fila vacía: se ignora
    if (raw.length > 80 || !(BARCODE_KINDS as readonly string[]).includes(line?.kind)) return null;
    if (seen.has(raw)) continue;
    seen.add(raw);
    out.push({ code: raw, kind: line.kind });
  }
  return out;
}

export interface ProductAttributes {
  color?: string | null;
  size?: string | null;
  model?: string | null;
  presentation?: string | null;
}

/** "Azul · Mediano · Modelo X" */
export function detailsText(p: ProductAttributes): string {
  return [p.color, p.size, p.model, p.presentation].map((v) => v?.trim()).filter(Boolean).join(' · ');
}

/** Palabras de búsqueda acotadas. */
export function searchWords(q: string | null | undefined): string[] {
  return (q || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((w) => w.slice(0, 50));
}
