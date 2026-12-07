'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { notify } from '@/components/ui/Toast';
import { api, operationKey } from '@/lib/client';
import { formatStock, packPlural } from '@/lib/packs';

interface Product {
  id: string;
  code: string;
  name: string;
  barcode?: string | null;
  boxBarcode?: string | null;
  factoryCode?: string | null;
  extraBarcodes?: { code: string; kind: 'unit' | 'box' }[];
  supplier?: string | null;
  quantity: number;
  unitsPerPack: number;
  packName?: string | null;
}

const field = 'min-h-11 px-4 py-2 border-2 border-gray-300 rounded-lg bg-white text-gray-900 focus:outline-none focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15';

/** Buscar (o escanear) un producto y sumarle stock en el momento. */
export function DirectEntry({ token, onAdded }: { token: string; onAdded: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  const [searched, setSearched] = useState('');
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState('');
  const [byPack, setByPack] = useState(false);
  const [saving, setSaving] = useState(false);
  // Restock (ingreso de mercadería) o devolución; se conserva al registrar varias seguidas
  const [kind, setKind] = useState<'restock' | 'devolucion'>('restock');
  const searchRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const key = useRef(operationKey());
  // Enter antes de que lleguen los resultados (los lectores de códigos lo envían de inmediato)
  const pendingEnter = useRef(false);

  // Llega con ?q=código desde el alta de productos
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('q');
    if (initial) {
      pendingEnter.current = true;
      setQuery(initial.slice(0, 100));
    }
  }, []);

  const choose = (p: Product, scannedBox = false) => {
    setSelected(p);
    setQuantity('');
    // Si se escaneó el código de la caja, la cantidad se cuenta en cajas
    setByPack(scannedBox && p.unitsPerPack > 1);
    setResults(null);
    setQuery('');
    key.current = operationKey();
  };

  // Al elegir (o escanear) un producto, el cursor pasa a la cantidad en cuanto el campo existe
  useEffect(() => {
    if (selected) quantityRef.current?.focus();
  }, [selected]);

  /** Elige sin ambigüedad: el único resultado, o el único cuyo código es exactamente lo escrito. */
  const chooseExact = (list: Product[], text: string) => {
    const t = text.trim().toLowerCase();
    const exact = list.filter((p) => [p.barcode, p.boxBarcode, p.code, p.factoryCode, ...(p.extraBarcodes ?? []).map((b) => b.code)].some((c) => c?.toLowerCase() === t));
    const only = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : null;
    // Si se escaneó un código de caja (el principal o uno adicional), la cantidad se cuenta en cajas
    if (only) choose(only, only.boxBarcode?.toLowerCase() === t || !!only.extraBarcodes?.some((b) => b.kind === 'box' && b.code.toLowerCase() === t));
    else if (exact.length > 1) notify('Varios productos tienen ese código: elige uno de la lista', 'warning');
  };

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults(null);
      setSearched('');
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const data = await api(token, `/api/inventory?${new URLSearchParams({ q: text, take: '8', sort: 'name' })}`);
        if (!current) return;
        setResults(data.items);
        setTotal(data.total);
        setSearched(text);
        if (pendingEnter.current) {
          pendingEnter.current = false;
          chooseExact(data.items, text);
        }
      } catch (e) {
        if (current) notify((e as Error).message, 'error');
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, query]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (results && searched === query.trim()) chooseExact(results, searched);
    else pendingEnter.current = true;
  };

  const units = (parseInt(quantity) || 0) * (selected && byPack ? selected.unitsPerPack : 1);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || saving) return;
    if (!/^\d+$/.test(quantity.trim()) || units < 1) {
      notify('Escribe una cantidad entera de al menos 1', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await api(token, '/api/restock/direct', { inventoryItemId: selected.id, quantity: units, kind, idempotencyKey: key.current });
      notify(
        res.duplicate ? 'Esa entrada ya estaba registrada' : `${kind === 'devolucion' ? 'Devolución' : 'Restock'}: +${units} piezas de ${res.item.name}. Stock: ${formatStock(res.item)}`,
        res.duplicate ? 'warning' : 'success'
      );
      setSelected(null);
      onAdded();
      setTimeout(() => searchRef.current?.focus(), 0);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Añadir al inventario" className="mb-6">
      <fieldset className="mb-4">
        <legend className="mb-1.5 text-sm font-semibold text-gray-900">Tipo de entrada</legend>
        <div className="grid grid-cols-2 gap-2">
          {([['restock', 'Restock', 'Ingreso de mercadería'], ['devolucion', 'Devolución', 'Producto que regresa']] as const).map(([value, title, help]) => (
            <label key={value} className={`flex cursor-pointer items-start gap-2 rounded-lg border-2 bg-white p-3 transition-[border-color] duration-150 ${kind === value ? 'border-[#1D4ED8]' : 'border-gray-200 hover:border-gray-300'}`}>
              <input type="radio" name="entry-kind" className="mt-1 size-4 accent-[#1D4ED8]" checked={kind === value} onChange={() => { setKind(value); key.current = operationKey(); }} />
              <span>
                <span className="block text-sm font-semibold text-gray-900">{title}</span>
                <span className="block text-xs text-gray-600">{help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <form onSubmit={submitSearch}>
        <label htmlFor="entry-search" className="mb-1.5 block text-sm font-semibold text-gray-900">Buscar o escanear el producto</label>
        <input
          id="entry-search"
          ref={searchRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={100}
          value={query}
          onChange={(e) => {
            pendingEnter.current = false;
            setQuery(e.target.value);
            if (e.target.value) setSelected(null);
          }}
          placeholder="Código de barras, código o nombre"
          className={`w-full ${field}`}
        />
      </form>

      {results && query.trim() && (
        results.length === 0 ? (
          <p className="py-4 text-center text-gray-500">No hay productos que coincidan.</p>
        ) : (
          <>
            <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-blue-100">
              {results.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => choose(p)} className="w-full px-3 py-2.5 text-left hover:bg-[#F3F7FF]">
                    <span className="block font-medium text-gray-900">{p.name}</span>
                    <span className="block text-xs text-gray-500 break-words">
                      {[p.barcode || p.code, p.supplier, `En almacén: ${formatStock(p)}`].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {total > results.length && <p className="mt-1 text-xs text-gray-500">Se muestran {results.length} de {total}: escribe más para afinar.</p>}
          </>
        )
      )}

      {selected && (
        <form onSubmit={save} className="mt-4 rounded-xl border-2 border-[#1D4ED8] p-4 anim-fade-up">
          <p className="font-semibold text-gray-900">{selected.name}</p>
          <p className="text-xs text-gray-500 break-words">
            {[selected.barcode || selected.code, selected.supplier].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-1 text-sm text-gray-700">En almacén: <strong>{formatStock(selected)}</strong></p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={quantityRef}
              type="number"
              inputMode="numeric"
              min={1}
              aria-label="Cantidad que ingresa"
              placeholder="Cantidad"
              value={quantity}
              onChange={(e) => {
                setQuantity(e.target.value);
                key.current = operationKey();
              }}
              className={`w-32 ${field}`}
            />
            {selected.unitsPerPack > 1 ? (
              <select aria-label="Unidad" value={byPack ? 'pack' : 'unit'} onChange={(e) => { setByPack(e.target.value === 'pack'); key.current = operationKey(); }} className={field}>
                <option value="unit">piezas</option>
                <option value="pack">{packPlural(selected.packName)} de {selected.unitsPerPack}</option>
              </select>
            ) : (
              <span className="text-sm text-gray-600">piezas</span>
            )}
          </div>
          {units > 0 && (
            <p className="mt-2 text-sm text-gray-700" aria-live="polite">
              Ingresan {units} piezas. Quedará: <strong>{formatStock({ ...selected, quantity: selected.quantity + units })}</strong>
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="submit" isLoading={saving}>{kind === 'devolucion' ? 'Registrar devolución' : 'Añadir al inventario'}</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => { setSelected(null); searchRef.current?.focus(); }}>Cancelar</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
