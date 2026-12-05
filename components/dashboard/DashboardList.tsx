'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { notify } from '@/components/ui/Toast';
import { api, dateTime, requestCode } from '@/lib/client';
import { label } from '@/lib/labels';
import { formatStock } from '@/lib/packs';

export type ListKind = 'low' | 'out' | 'pending' | 'toDispatch' | 'venta' | 'reposicion';

const TITLES: Record<ListKind, string> = {
  low: 'Productos con stock bajo',
  out: 'Productos agotados',
  pending: 'Solicitudes pendientes de revisión',
  toDispatch: 'Solicitudes por despachar',
  venta: 'Salidas a venta (30 días)',
  reposicion: 'Salidas a reposición (30 días)',
};

interface Data {
  columns: string[];
  rows: (string | number)[][];
}

// Fecha en hora de Bolivia (UTC-4)
const localDay = (daysAgo: number) => new Date(Date.now() - 4 * 3600_000 - daysAgo * 86_400_000).toISOString().split('T')[0];

/** Trae todas las páginas de una lista de la API. */
async function all(token: string, url: string, key: string, take: number): Promise<any[]> {
  const out: any[] = [];
  for (let skip = 0; ; skip += take) {
    const data = await api(token, `${url}&take=${take}&skip=${skip}`);
    out.push(...data[key]);
    if (data[key].length < take || out.length >= data.total) return out;
  }
}

async function load(token: string, kind: ListKind): Promise<Data> {
  if (kind === 'low' || kind === 'out') {
    const items = await all(token, `/api/inventory?status=${kind === 'low' ? 'low_stock' : 'out_of_stock'}&sort=name`, 'items', 100);
    return {
      columns: ['Producto', 'Código', 'Marca', 'En almacén', 'Mínimo'],
      rows: items.map((p) => [p.name, p.barcode || p.code, p.supplier || '—', formatStock(p), p.minStockLevel]),
    };
  }
  if (kind === 'pending' || kind === 'toDispatch') {
    const statuses = kind === 'pending' ? ['pending'] : ['approved', 'partially_dispatched'];
    const requests = (await Promise.all(statuses.map((s) => all(token, `/api/requests?status=${s}`, 'requests', 50)))).flat();
    return {
      columns: ['Número', 'Solicitante', 'Fecha', 'Productos', 'Estado'],
      rows: requests.map((r) => [requestCode(r.number), r.requester.name, dateTime(r.createdAt), `${r.preview.join(', ')}${r.itemCount > r.preview.length ? ` y ${r.itemCount - r.preview.length} más` : ''}`, label(r.status)]),
    };
  }
  const movements = await all(token, `/api/movements?type=${kind}&from=${localDay(30)}`, 'movements', 100);
  return {
    columns: ['Fecha', 'Producto', 'Código', 'Piezas', 'Entregó'],
    rows: movements.map((m) => [dateTime(m.dispatchedAt), m.productName, m.productCode, m.dispatchedQty, m.dispatcher || '—']),
  };
}

export function DashboardList({ token, kind, onClose }: { token: string; kind: ListKind; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    let current = true;
    setData(null);
    panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    load(token, kind)
      .then((d) => current && setData(d))
      .catch((e) => {
        if (!current) return;
        notify(e.message, 'error');
        setData({ columns: [], rows: [] });
      });
    return () => {
      current = false;
    };
  }, [token, kind]);

  // El navegador genera el PDF ("Guardar como PDF"); el título de la página es el nombre sugerido
  const exportPdf = () => {
    const title = document.title;
    document.title = `${TITLES[kind]} ${localDay(0)}`;
    window.addEventListener('afterprint', () => (document.title = title), { once: true });
    window.print();
  };

  return (
    <section ref={panel} aria-label={TITLES[kind]} className="mb-6 rounded-lg border border-blue-100 bg-white p-4 shadow-sm print:border-0 print:p-0 print:shadow-none">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#0B1B4D]">{TITLES[kind]}</h2>
          {data && <p className="text-sm text-gray-600">{data.rows.length.toLocaleString('es-BO')} {data.rows.length === 1 ? 'registro' : 'registros'}</p>}
          <p className="hidden text-sm text-gray-600 print:block">Tu Librería Líder · Generado el {new Date().toLocaleString('es-BO')}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button size="sm" disabled={!data?.rows.length} onClick={exportPdf}>Exportar a PDF</Button>
          <Button size="sm" variant="secondary" onClick={onClose}>Cerrar</Button>
        </div>
      </div>
      {!data ? (
        <TableSkeleton label="Cargando lista..." />
      ) : data.rows.length === 0 ? (
        <p className="py-6 text-center text-gray-500">No hay registros.</p>
      ) : (
        <div className="max-h-[28rem] overflow-auto print:max-h-none print:overflow-visible">
          <table className="w-full min-w-[34rem] text-left text-sm print:min-w-0 print:text-[11px]">
            <thead className="sticky top-0 bg-[#F3F7FF] print:static">
              <tr>
                {data.columns.map((c) => (
                  <th key={c} className="px-2 py-2 text-xs font-semibold uppercase tracking-wide text-[#0B1B4D]">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, i) => (
                <tr key={i} className="border-b border-gray-100 align-top [break-inside:avoid]">
                  {row.map((cell, j) => (
                    <td key={j} className="px-2 py-1.5 text-gray-900 break-words">{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
