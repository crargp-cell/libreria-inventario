import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUser, handleError, HttpError } from '@/lib/auth/guard';
import { MANAGERS } from '@/lib/auth/roles';
import { logAudit } from '@/lib/audit';
import { clientIp } from '@/lib/http';
import { retiredCode } from '@/lib/products';
import { requestCode } from '@/lib/codes';

/**
 * Da de baja un producto: deja de aparecer en todo el sistema (solo el superadmin lo ve) y libera
 * su código. No se borra: su historial de salidas y entradas se conserva.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, MANAGERS);
    const { id } = await params;

    const item = await prisma.$transaction(async (tx) => {
      // La fila queda bloqueada: un despacho o una entrada simultáneos esperan a que termine
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findUnique({ where: { id }, select: { code: true, name: true, quantity: true, hidden: true } });
      if (!current || current.hidden) throw new HttpError(404, 'Producto no encontrado');

      const open = await tx.stockRequest.findFirst({
        where: { status: { in: ['pending', 'approved', 'partially_dispatched'] }, items: { some: { inventoryItemId: id } } },
        select: { number: true },
      });
      if (open) throw new HttpError(409, `Está en el pedido ${requestCode(open.number)} sin terminar: complétalo o cancélalo antes de dar de baja`);
      if (await tx.restockRequest.count({ where: { inventoryItemId: id, status: 'pending' } })) {
        throw new HttpError(409, 'Tiene una entrada pendiente de aprobar: resuélvela antes de dar de baja');
      }

      await tx.inventoryItem.update({ where: { id }, data: { hidden: true, code: retiredCode(current.code, id) } });
      return current;
    });

    await logAudit({
      action: 'UPDATE',
      entityType: 'INVENTORY_ITEM',
      entityId: id,
      userId: user.userId,
      changes: { deactivated: true, code: item.code, name: item.name, quantity: item.quantity },
      ipAddress: clientIp(req),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleError(error, 'Error deactivating product:');
  }
}
