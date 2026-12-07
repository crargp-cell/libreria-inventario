import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireUser, handleError, HttpError } from '@/lib/auth/guard';
import { MANAGERS } from '@/lib/auth/roles';
import { auditActions } from '@/lib/audit';
import { clientIp, readJson } from '@/lib/http';
import { stockStatus, toInt } from '@/lib/validate';

const MAX_STOCK = 10_000_000;

// Entrada directa: suma stock en el momento y queda registrada como una entrada ya aprobada.
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser(req, MANAGERS);
    const body = await readJson(req);
    const { inventoryItemId, idempotencyKey: key } = body;
    const quantity = toInt(body.quantity, 1, 1_000_000);
    if (typeof inventoryItemId !== 'string' || !inventoryItemId) throw new HttpError(400, 'Elige un producto');
    if (quantity === null) throw new HttpError(400, 'La cantidad debe ser un entero de 1 o más');
    const kind = body.kind === undefined ? 'restock' : body.kind;
    if (kind !== 'restock' && kind !== 'devolucion') throw new HttpError(400, 'El tipo debe ser restock o devolución');
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw new HttpError(400, 'Falta la clave de la operación');

    // La clave forma el identificador de la entrada: repetir la misma operación no puede sumar dos veces
    const id = `dir-${key}`;
    let duplicate = false;
    try {
      await prisma.$transaction(async (tx) => {
        const found = await tx.inventoryItem.findUnique({ where: { id: inventoryItemId }, select: { hidden: true } });
        if (!found || found.hidden) throw new HttpError(404, 'Producto no encontrado');
        await tx.restockRequest.create({
          data: { id, inventoryItemId, quantityRequested: quantity, kind, status: 'approved', createdById: user.userId, approvedById: user.userId, approvedAt: new Date() },
        });
        const item = await tx.inventoryItem.update({
          where: { id: inventoryItemId },
          data: { quantity: { increment: quantity }, lastRestocked: new Date() },
        });
        if (item.quantity > MAX_STOCK) throw new HttpError(400, 'El stock resultante es demasiado grande');
        await tx.inventoryItem.update({ where: { id: item.id }, data: { status: stockStatus(item.quantity, item.minStockLevel) } });
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      const previous = await prisma.restockRequest.findUnique({ where: { id } });
      if (!previous || previous.createdById !== user.userId || previous.inventoryItemId !== inventoryItemId || previous.kind !== kind) {
        throw new HttpError(409, 'Esa operación ya fue registrada con otros datos');
      }
      duplicate = true;
    }

    if (!duplicate) await auditActions.restockApproved(user.userId, id, clientIp(req));
    const item = await prisma.inventoryItem.findUniqueOrThrow({
      where: { id: inventoryItemId },
      select: { id: true, name: true, quantity: true, unitsPerPack: true, packName: true },
    });
    return NextResponse.json({ duplicate, item }, { status: duplicate ? 200 : 201 });
  } catch (error) {
    return handleError(error, 'Error registering direct entry:');
  }
}
