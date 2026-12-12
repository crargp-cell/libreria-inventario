// Carga "INVENTARIO 2026 FIN.xlsx" (SOLO la hoja ALMACEN).
//
//   npm run db:import-almacen -- --actualizar            ensayo: no modifica nada
//   npm run db:import-almacen -- --actualizar --apply    aplica en una sola transacción
//
//   --actualizar   actualiza los productos que coinciden y agrega los nuevos; los demás no se tocan
//   --reemplazar   además elimina los que no están en el Excel (con historial: quedan en 0 y ocultos)
//   --hosting      usa la base de .env.hosting en lugar de la local
//
// Los códigos de barras se guardan como TEXTO. Los casos dudosos no se adivinan: quedan en el reporte.
import { PrismaClient } from '@prisma/client';
import * as XLSX from 'xlsx';
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { inferPack } from '../lib/packs';
import { retiredCode } from '../lib/products';

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const MODE = args.includes('--reemplazar') ? 'reemplazar' : args.includes('--actualizar') ? 'actualizar' : null;
const FILE = args.find((a) => a.endsWith('.xlsx')) || path.join(root, 'INVENTARIO 2026 FIN.xlsx');
const REPORT = path.join(root, 'docs', 'revision-inventario-2026.xlsx');

const url = args.includes('--hosting')
  ? fs.readFileSync(path.join(root, '.env.hosting'), 'utf8').match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)/m)?.[1]
  : undefined;
if (args.includes('--hosting') && !url) throw new Error('Falta DATABASE_URL en .env.hosting');
const prisma = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const norm = (v: unknown) => text(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const isBarcode = (s: string) => /^\d{8,14}$/.test(s);

/** Dígito verificador EAN / UPC. */
function checkDigit(s: string) {
  const digits = s.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((t, n, i) => t + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

interface Row {
  line: number;
  barcode: string;
  boxBarcode: string;
  name: string;
  factoryCode: string;
  brand: string;
  stock: number | null;
  unit: string;
  price: number | null;
  unitsPerPack: number;
  packName: string | null;
  notes: string[];
}

function readRows(): Row[] {
  const sheet = XLSX.readFile(FILE).Sheets['ALMACEN'];
  if (!sheet) throw new Error('Falta la hoja ALMACEN');
  // raw: se toma el valor guardado, no el texto que Excel muestra (4.0267E+12)
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
  const header = rows[0].map(norm);
  const expected = ['CODIGO DE BARRA DE PRODUCTO', 'CODIGO DE BARRA DE CAJA', 'DESCRIPCION', 'CODIGO PRODUCTO', 'MARCA', 'STOCK', 'UNIDAD DE MEDIDA'];
  if (expected.some((h, i) => header[i] !== h)) throw new Error(`Columnas inesperadas: ${header.join(' | ')}`);

  return rows.slice(1).flatMap((r, i) => {
    const notes: string[] = [];
    const code = (v: unknown, what: string) => {
      if (typeof v === 'number' && !Number.isSafeInteger(v)) {
        notes.push(`${what}: Excel perdió dígitos`);
        return '';
      }
      let s = text(v);
      if (/^\d{11}$/.test(s) && checkDigit('0' + s)) {
        notes.push(`${what}: se repuso el cero inicial (${s} → 0${s})`);
        s = '0' + s;
      }
      if (s && !isBarcode(s)) notes.push(`${what}: no es un código de barras estándar`);
      else if (s && !checkDigit(s)) notes.push(`${what}: el dígito verificador no cuadra`);
      return s;
    };
    const name = text(r[2]);
    if (!name) return [];
    const stock = typeof r[5] === 'number' && Number.isInteger(r[5]) && r[5] >= 0 ? r[5] : null;
    if (stock === null) notes.push('Stock vacío o ilegible: entra en 0, hay que contarlo');
    // STOCK viene en PIEZAS. Si la unidad dice cuántas trae el empaque ("CAJA 12 PZS."), el sistema
    // muestra el mismo producto como cajas + piezas sueltas.
    const unit = text(r[6]);
    const pack = inferPack({ PAQUETE: unit });
    if (!pack.unitsPerPack && /CAJ|PQ|PAQ|BOLSA|SET|DOCENA/i.test(unit)) notes.push(`Unidad "${unit}" sin cantidad por empaque: queda en piezas`);
    // PRECIO es opcional: vacío no cambia el precio que ya tenga el producto
    const price = typeof r[7] === 'number' && r[7] >= 0 ? Math.round(r[7] * 100) / 100 : null;
    if (price === null && text(r[7])) notes.push(`Precio ilegible: "${text(r[7])}"`);
    return [{
      price,
      unitsPerPack: pack.unitsPerPack ?? 1,
      packName: pack.packName,
      line: i + 2,
      barcode: code(r[0], 'Barras producto').slice(0, 80),
      boxBarcode: code(r[1], 'Barras caja').slice(0, 80),
      name: name.slice(0, 200),
      factoryCode: text(r[3]).slice(0, 80),
      brand: text(r[4]).slice(0, 120),
      stock,
      unit: unit.slice(0, 80),
      notes,
    }];
  });
}

const count = <T>(list: T[], key: (v: T) => string) => {
  const map = new Map<string, T[]>();
  for (const item of list) {
    const k = key(item);
    if (k) map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
};

async function main() {
  if (!MODE) throw new Error('Indica --actualizar o --reemplazar');
  if (!fs.existsSync(FILE)) throw new Error(`Archivo no encontrado: ${FILE}`);
  const rows = readRows();

  const migrated = (
    await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'InventoryItem' AND column_name = 'barcode'`
  )[0].n > 0;
  if (APPLY && !migrated) throw new Error('Primero aplica las migraciones en esta base (prisma migrate deploy)');

  const db = await prisma.inventoryItem.findMany({
    where: { hidden: false }, // los dados de baja no se tocan ni se reactivan
    select: {
      id: true, code: true, name: true, supplier: true, description: true, minStockLevel: true, unitPrice: true, quantity: true,
      ...(migrated ? { barcode: true } : {}),
      _count: { select: { orderLineItems: true, restockRequests: true, requestItems: true, dispatchItems: true } },
    },
  });
  const dbBarcode = (d: (typeof db)[number]) =>
    (d as { barcode?: string | null }).barcode || (isBarcode(d.code) ? d.code : d.description?.match(/Barras: (\d{8,14})/)?.[1]) || '';

  // Código interno: el de barras si es estándar y no se repite; si no, una huella estable del producto
  const rowsByBarcode = count(rows, (r) => (isBarcode(r.barcode) ? r.barcode : ''));
  const used = new Map<string, number>();
  const wanted = rows.map((r) => {
    if ((rowsByBarcode.get(r.barcode)?.length ?? 0) > 1) r.notes.push(`Código de barras repetido en las filas ${rowsByBarcode.get(r.barcode)!.map((x) => x.line).join(', ')}`);
    const base = rowsByBarcode.get(r.barcode)?.length === 1
      ? r.barcode
      : 'LID-' + createHash('sha1').update(`${norm(r.name)}|${norm(r.brand)}|${norm(r.factoryCode)}`).digest('hex').slice(0, 8).toUpperCase();
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    return { ...r, code: n === 1 ? base : `${base}-${n}` };
  });

  // Emparejamiento: cada producto de la base se usa una sola vez y solo si la coincidencia es única
  const taken = new Set<string>();
  const match = new Map<number, (typeof db)[number]>();
  const pair = (rowKey: (r: (typeof wanted)[number]) => string, dbKey: (d: (typeof db)[number]) => string) => {
    const left = count(wanted.filter((r) => !match.has(r.line)), rowKey);
    const right = count(db.filter((d) => !taken.has(d.id)), dbKey);
    for (const [key, list] of left) {
      const found = right.get(key);
      if (list.length === 1 && found?.length === 1) {
        match.set(list[0].line, found[0]);
        taken.add(found[0].id);
      }
    }
  };
  pair((r) => (isBarcode(r.barcode) ? r.barcode : ''), dbBarcode);
  pair((r) => r.code, (d) => d.code);
  pair((r) => `${norm(r.name)}|${norm(r.brand)}`, (d) => `${norm(d.name)}|${norm(d.supplier)}`);

  const updates = wanted.filter((r) => match.has(r.line));
  const creates = wanted.filter((r) => !match.has(r.line));
  const others = db.filter((d) => !taken.has(d.id));
  const withHistory = others.filter((d) => Object.values(d._count).some((c) => c > 0));
  const removable = others.filter((d) => !withHistory.includes(d));

  // Un código interno nuevo no puede chocar con uno que se queda
  const staying = new Set([...db.filter((d) => taken.has(d.id)), ...(MODE === 'actualizar' ? others : withHistory)].map((d) => d.code));
  for (const r of creates) {
    let code = r.code;
    for (let n = 2; staying.has(code); n++) code = `${r.code}-N${n}`;
    r.code = code;
    staying.add(code);
  }

  console.log(`Base: ${args.includes('--hosting') ? 'la de .env.hosting' : 'la de .env'} · modo: ${MODE}`);
  console.log(`Excel (hoja ALMACEN): ${rows.length} productos · ${rows.reduce((s, r) => s + (r.stock ?? 0), 0)} unidades`);
  console.log(`Con cajas o paquetes: ${rows.filter((r) => r.unitsPerPack > 1).length} · con precio en el Excel: ${rows.filter((r) => r.price !== null).length}`);
  console.log(`Se actualizan: ${updates.length} · se agregan: ${creates.length}`);
  console.log(
    MODE === 'actualizar'
      ? `No se tocan (no están en el Excel): ${others.length} productos con ${others.reduce((s, d) => s + d.quantity, 0)} unidades`
      : `Se eliminan: ${removable.length} · quedan en 0 por tener historial: ${withHistory.length}`
  );

  // El reporte es un .xlsx con celdas de texto: un CSV volvería a dañar los códigos al abrirlo
  const review = wanted.filter((r) => r.notes.length);
  const sheet = XLSX.utils.aoa_to_sheet([
    ['FILA DEL EXCEL', 'DESCRIPCION', 'MARCA', 'CODIGO DE BARRA DE PRODUCTO', 'CODIGO DE BARRA DE CAJA', 'REVISAR'],
    ...review.map((r) => [r.line, r.name, r.brand, r.barcode, r.boxBarcode, r.notes.join('; ')]),
  ]);
  sheet['!cols'] = [16, 60, 18, 30, 30, 90].map((wch) => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'REVISAR');
  XLSX.writeFile(book, REPORT);
  console.log(`Filas para revisar: ${review.length} (${REPORT})`);

  if (!APPLY) {
    console.log('\nENSAYO: no se modificó la base. Usa --apply para aplicar.');
    return;
  }

  const category =
    (await prisma.category.findUnique({ where: { name: 'General' } })) ??
    (await prisma.category.create({ data: { name: 'General' } }));
  const status = (quantity: number, min: number) => (quantity === 0 ? 'out_of_stock' : quantity < min ? 'low_stock' : 'in_stock');
  const data = (r: (typeof wanted)[number]) => ({
    name: r.name,
    barcode: r.barcode || null,
    boxBarcode: r.boxBarcode || null,
    factoryCode: r.factoryCode || null,
    supplier: r.brand || null,
    presentation: r.unit || null,
    quantity: r.stock ?? 0,
    unitsPerPack: r.unitsPerPack,
    packName: r.packName,
    hidden: false,
    ...(r.price !== null ? { unitPrice: r.price } : {}),
  });

  await prisma.$transaction(
    async (tx) => {
      if (MODE === 'reemplazar') {
        for (let i = 0; i < removable.length; i += 2000) {
          await tx.inventoryItem.deleteMany({ where: { id: { in: removable.slice(i, i + 2000).map((d) => d.id) } } });
        }
        for (const d of withHistory) {
          await tx.inventoryItem.update({ where: { id: d.id }, data: { quantity: 0, status: 'out_of_stock', hidden: true, code: retiredCode(d.code, d.id) } });
        }
      }
      for (const r of updates) {
        const current = match.get(r.line)!;
        await tx.inventoryItem.update({
          where: { id: current.id },
          data: {
            ...data(r),
            // La descripción generada por importaciones anteriores ya está en campos propios
            ...(/^(Código|Barras|Unidad):/.test(current.description ?? '') ? { description: null } : {}),
            status: status(r.stock ?? 0, current.minStockLevel),
          },
        });
      }
      for (let i = 0; i < creates.length; i += 500) {
        await tx.inventoryItem.createMany({
          data: creates.slice(i, i + 500).map((r) => ({
            unitPrice: 0,
            ...data(r),
            code: r.code,
            categoryId: category.id,
            status: status(r.stock ?? 0, 10),
          })),
        });
      }
    },
    { timeout: 600_000, maxWait: 30_000 }
  );

  const total = await prisma.inventoryItem.count();
  const sum = await prisma.inventoryItem.aggregate({ _sum: { quantity: true } });
  console.log(`\nAPLICADO. Productos en la base: ${total} · unidades: ${sum._sum.quantity}`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
