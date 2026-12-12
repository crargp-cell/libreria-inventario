'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { notify } from '@/components/ui/Toast';
import { api } from '@/lib/client';
import { formatStock } from '@/lib/packs';
import { originalCode } from '@/lib/products';

interface Item {
  id: string;
  code: string;
  name: string;
  supplier?: string | null;
  barcode?: string | null;
  quantity: number;
  unitsPerPack: number;
  packName?: string | null;
}

const PAGE = 25;

/** Productos dados de baja. Solo el superadmin llega aquí (el servidor lo exige). */
export function DeactivatedList({ token }: { token: string }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<Item[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const params = new URLSearchParams({ deactivated: '1', sort: 'name', take: String(PAGE), skip: String(page * PAGE) });
    if (query.trim()) params.set('q', query.trim());
    try {
      const data = await api(token, `/api/inventory?${params}`);
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setItems([]);
      notify((e as Error).message, 'error');
    }
  }, [token, query, page]);

  useEffect(() => {
    const timer = setTimeout(load, query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  const reactivate = async (item: Item) => {
    if (!confirm(`¿Reactivar "${item.name}"? Volverá a aparecer en el inventario y los pedidos.`)) return;
    setBusy(item.id);
    try {
      const res = await api(token, `/api/inventory/${item.id}/reactivate`, {});
      notify(res.renamed ? `Reactivado con el código ${res.code}, porque el anterior ya lo usa otro producto` : 'Producto reactivado', res.renamed ? 'warning' : 'success');
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <Card title={`Productos dados de baja (${total.toLocaleString('es-BO')})`}>
      <p className="mb-3 text-sm text-gray-600">No aparecen en el inventario, los pedidos, los reportes ni la descarga. Su historial se conserva.</p>
      <input
        type="search"
        aria-label="Buscar entre los dados de baja"
        placeholder="Buscar por nombre, marca o código..."
        maxLength={100}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(0);
        }}
        className="mb-3 w-full min-h-11 px-4 py-2 border-2 border-gray-300 rounded-lg text-gray-900 focus:outline-none focus:border-[#1D4ED8]"
      />
      {items === null ? (
        <TableSkeleton label="Cargando..." />
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-gray-500">No hay productos dados de baja.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{item.name}</p>
                <p className="text-xs text-gray-500 break-words">
                  {[item.barcode || originalCode(item.code), item.supplier, `En stock al darlo de baja: ${formatStock(item)}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              <Button size="sm" variant="secondary" isLoading={busy === item.id} disabled={!!busy} onClick={() => reactivate(item)}>
                Reactivar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {total > PAGE && (
        <div className="mt-3 flex justify-end gap-2">
          <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
          <Button size="sm" variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </div>
      )}
    </Card>
  );
}
