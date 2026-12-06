import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/db';
import { requireUser, handleError } from '@/lib/auth/guard';
import { MONEY, STAFF, has } from '@/lib/auth/roles';
import { label } from '@/lib/labels';

// Inventario completo en Excel. Los códigos van como celdas de TEXTO para que Excel no los convierta
// en números (notación científica, ceros iniciales perdidos). Los precios solo para quien puede verlos.
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req, STAFF);
    const prices = has(MONEY, user.role);
    const items = await prisma.inventoryItem.findMany({
      where: { hidden: false },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        code: true, barcode: true, boxBarcode: true, name: true, factoryCode: true, supplier: true, quantity: true,
        presentation: true, unitsPerPack: true, packName: true, minStockLevel: true, status: true, unitPrice: true,
        genericName: true, color: true, size: true, model: true, category: { select: { name: true } },
        extraBarcodes: { select: { code: true, kind: true }, orderBy: { createdAt: 'asc' } },
      },
    });

    // [encabezado, ancho, valor, es código]
    type Column = [string, number, (i: (typeof items)[number]) => string | number, boolean?];
    const columns: Column[] = [
      ['CODIGO DE BARRA DE PRODUCTO', 30, (i) => i.barcode ?? '', true],
      ['CODIGO DE BARRA DE CAJA', 30, (i) => i.boxBarcode ?? '', true],
      ['DESCRIPCION', 60, (i) => i.name],
      ['CODIGO PRODUCTO', 20, (i) => i.factoryCode ?? '', true],
      ['MARCA', 18, (i) => i.supplier ?? ''],
      ['STOCK', 10, (i) => i.quantity],
      ['UNIDAD DE MEDIDA', 20, (i) => i.presentation ?? ''],
      // Las primeras columnas repiten el formato de la planilla del almacén
      ...(prices ? ([['PRECIO', 12, (i) => i.unitPrice]] as Column[]) : []),
      ['PIEZAS POR CAJA', 16, (i) => (i.unitsPerPack > 1 ? i.unitsPerPack : '')],
      ['CAJAS O PAQUETES', 18, (i) => (i.unitsPerPack > 1 ? Math.floor(i.quantity / i.unitsPerPack) : '')],
      ['PIEZAS SUELTAS', 16, (i) => (i.unitsPerPack > 1 ? i.quantity % i.unitsPerPack : '')],
      ['CODIGO INTERNO', 22, (i) => i.code, true],
      ['CATEGORIA', 18, (i) => i.category.name],
      ['ESTADO', 14, (i) => label(i.status)],
      ['STOCK MINIMO', 14, (i) => i.minStockLevel],
      ['PRODUCTO GENERICO', 22, (i) => i.genericName ?? ''],
      ['COLOR', 14, (i) => i.color ?? ''],
      ['TAMAÑO', 14, (i) => i.size ?? ''],
      ['MODELO', 18, (i) => i.model ?? ''],
      ['OTROS CODIGOS DE BARRA DE PRODUCTO', 34, (i) => i.extraBarcodes.filter((b) => b.kind === 'unit').map((b) => b.code).join(', '), true],
      ['OTROS CODIGOS DE BARRA DE CAJA', 34, (i) => i.extraBarcodes.filter((b) => b.kind === 'box').map((b) => b.code).join(', '), true],
    ];

    const sheet = XLSX.utils.aoa_to_sheet([columns.map((c) => c[0]), ...items.map((i) => columns.map((c) => c[2](i)))]);
    sheet['!cols'] = columns.map((c) => ({ wch: c[1] }));
    sheet['!autofilter'] = { ref: sheet['!ref']! };
    columns.forEach(([, , , isCode], c) => {
      if (!isCode) return;
      for (let r = 1; r <= items.length; r++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        if (cell) Object.assign(cell, { t: 's', v: String(cell.v), z: '@' });
      }
    });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'ALMACEN');
    const file: Buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true });

    // Fecha de Bolivia (UTC-4)
    const day = new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(file), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="inventario-${day}.xlsx"`,
      },
    });
  } catch (error) {
    return handleError(error, 'Error exporting inventory:');
  }
}
