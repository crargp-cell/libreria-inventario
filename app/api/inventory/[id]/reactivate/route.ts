import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireUser, handleError, HttpError } from '@/lib/auth/guard';
import { SUPERADMIN } from '@/lib/auth/roles';
import { logAudit } from '@/lib/audit';
import { clientIp } from '@/lib/http';
import { originalCode } from '@/lib/products';

/** Vuelve a activar un producto dado de baja. Si su código ya lo usa otro, se le asigna uno parecido. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, SUPERADMIN);
    const { id } = await params;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.inventoryItem.findUnique({ where: { id }, select: { code: true, name: true, hidden: true } });
      if (!current || !current.hidden) throw new HttpError(404, 'Ese producto no está dado de baja');

      const base = originalCode(current.code);
      let code = base;
      for (let n = 2; await tx.inventoryItem.findUnique({ where: { code }, select: { id: true } }).then((found) => found && found.id !== id); n++) {
        code = `${base}-${n}`;
      }
      await tx.inventoryItem.update({ where: { id }, data: { hidden: false, code } });
      return { name: current.name, code, renamed: code !== base };
    });

    await logAudit({
      action: 'UPDATE',
      entityType: 'INVENTORY_ITEM',
      entityId: id,
      userId: user.userId,
      changes: { reactivated: true, code: result.code, name: result.name },
      ipAddress: clientIp(req),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleError(error, 'Error reactivating product:');
  }
}
