'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { StockFields } from '@/components/StockFields';
import { BarcodeList, type ExtraBarcode } from '@/components/inventory/BarcodeList';
import { notify } from '@/components/ui/Toast';
import { api } from '@/lib/client';
import { resizeImage } from '@/lib/image';
import { formatStock } from '@/lib/packs';

interface Category {
  id: string;
  name: string;
}

interface Existing {
  id: string;
  code: string;
  name: string;
  barcode?: string | null;
  boxBarcode?: string | null;
  extraBarcodes?: { code: string }[];
  quantity: number;
  unitsPerPack: number;
  packName?: string | null;
}

const EMPTY = {
  barcode: '', name: '', supplier: '', quantity: '', unitsPerPack: '1', packName: 'Caja', minStockLevel: '',
  unitPrice: '', code: '', boxBarcode: '', factoryCode: '', genericName: '', color: '', size: '', model: '', presentation: '', image: '',
};

const SERVER_MESSAGES: Record<string, string> = {
  'Product code already exists': 'Ya existe un producto con ese código. Escribe otro "Código interno" en Más datos.',
  'Missing required fields': 'Faltan datos obligatorios',
  'Category is inactive': 'Esa categoría está desactivada',
};

/** Alta rápida: lo indispensable a la vista, el resto en "Más datos", y se puede cargar uno tras otro. */
export function QuickProduct({ token, categories, onSaved, onClose }: { token: string; categories: Category[]; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState(EMPTY);
  const [categoryId, setCategoryId] = useState('');
  const [extras, setExtras] = useState<ExtraBarcode[]>([]);
  const [existing, setExisting] = useState<Existing[]>([]);
  const [saving, setSaving] = useState(false);
  const barcodeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));
  const category = categoryId || categories.find((c) => c.name === 'General')?.id || categories[0]?.id || '';

  useEffect(() => barcodeRef.current?.focus(), []);

  // Avisa si el código ya está registrado, para no duplicar el producto
  useEffect(() => {
    const code = form.barcode.trim();
    setExisting([]);
    if (code.length < 4) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const data = await api(token, `/api/inventory?${new URLSearchParams({ q: code, take: '10' })}`);
        const same = (v?: string | null) => v?.toLowerCase() === code.toLowerCase();
        if (current) setExisting((data.items as Existing[]).filter((p) => same(p.barcode) || same(p.boxBarcode) || same(p.code) || p.extraBarcodes?.some((b) => same(b.code))));
      } catch {
        /* el aviso es una ayuda: si falla, el servidor sigue validando al guardar */
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [token, form.barcode]);

  const save = async (another: boolean) => {
    if (saving) return;
    const quantity = Number(form.quantity);
    if (!form.name.trim()) {
      notify('Escribe el nombre del producto', 'warning');
      nameRef.current?.focus();
      return;
    }
    if (form.quantity.trim() === '' || !Number.isInteger(quantity) || quantity < 0) {
      notify('Escribe la cantidad (0 si todavía no hay)', 'warning');
      return;
    }
    if (!category) {
      notify('Primero crea una categoría', 'warning');
      return;
    }
    const barcode = form.barcode.trim();
    // El código interno se completa solo: el de barras si hay; si no, uno automático
    const code = form.code.trim() || (barcode && barcode.length <= 40 ? barcode : `P-${Date.now().toString(36).toUpperCase()}`);
    setSaving(true);
    try {
      await api(token, '/api/inventory', {
        code,
        name: form.name.trim(),
        categoryId: category,
        quantity,
        unitsPerPack: Math.max(1, parseInt(form.unitsPerPack) || 1),
        packName: form.packName,
        minStockLevel: form.minStockLevel === '' ? 10 : Number(form.minStockLevel),
        unitPrice: form.unitPrice === '' ? 0 : Number(form.unitPrice),
        barcode: barcode || undefined,
        supplier: form.supplier.trim() || undefined,
        boxBarcode: form.boxBarcode.trim() || undefined,
        factoryCode: form.factoryCode.trim() || undefined,
        genericName: form.genericName.trim() || undefined,
        color: form.color.trim() || undefined,
        size: form.size.trim() || undefined,
        model: form.model.trim() || undefined,
        presentation: form.presentation.trim() || undefined,
        image: form.image || undefined,
        extraBarcodes: extras,
      });
      notify(`${form.name.trim()} agregado`);
      onSaved();
      if (!another) {
        onClose();
        return;
      }
      // El siguiente producto empieza con TODOS los campos vacíos
      setForm(EMPTY);
      setCategoryId('');
      setExtras([]);
      barcodeRef.current?.focus();
    } catch (e) {
      const message = (e as Error).message;
      notify(SERVER_MESSAGES[message] ?? message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const extra = (key: keyof typeof EMPTY, label: string) => (
    <Input label={label} maxLength={80} autoComplete="off" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
  );

  return (
    <Card title="Nuevo producto" className="mb-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(true);
        }}
        className="space-y-4"
      >
        {/* También arriba: así no hay que bajar hasta el final para guardar */}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={saving}>Guardar y agregar otro</Button>
          <Button type="button" variant="secondary" disabled={saving} onClick={() => save(false)}>Guardar y cerrar</Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <Input
              ref={barcodeRef}
              label="Código de barras (escanéalo; déjalo vacío si no tiene)"
              maxLength={80}
              autoComplete="off"
              enterKeyHint="next"
              value={form.barcode}
              onChange={(e) => set({ barcode: e.target.value })}
              // El lector envía Enter al terminar: pasa al nombre en lugar de guardar
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  nameRef.current?.focus();
                }
              }}
            />
            {existing.length > 0 && (
              <div role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">Ese código ya está registrado:</p>
                <ul>
                  {existing.map((p) => (
                    <li key={p.id} className="mt-1">
                      {p.name} · {formatStock(p)}{' '}
                      <Link href={`/dashboard/restock?q=${encodeURIComponent(p.code)}`} className="font-semibold text-[#1D4ED8] underline">
                        Sumarle stock
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="md:col-span-2">
            <Input ref={nameRef} label="Nombre" maxLength={200} autoComplete="off" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          {extra('supplier', 'Marca')}
          {extra('presentation', 'Presentación')}
          <Input label="Stock mínimo (avisa si baja de aquí; vacío = 10)" placeholder="10" type="number" min={0} inputMode="numeric" value={form.minStockLevel} onChange={(e) => set({ minStockLevel: e.target.value })} />
          <StockFields value={{ quantity: form.quantity, unitsPerPack: form.unitsPerPack, packName: form.packName }} onChange={(v) => set(v)} />
          {extra('boxBarcode', 'Código de barras de la caja')}
          <BarcodeList value={extras} onChange={setExtras} />
          {extra('factoryCode', 'Código de fabricante')}
        </div>

        <details className="rounded-lg border border-blue-100 bg-[#F3F7FF] px-4 py-2">
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-[#1D4ED8]">Más datos (opcional): precio, categoría, foto</summary>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-3">
            <div>
              <label htmlFor="quick-category" className="mb-1.5 block text-sm font-semibold text-gray-900">Categoría</label>
              <select id="quick-category" value={category} onChange={(e) => setCategoryId(e.target.value)} className="w-full min-h-11 px-3 py-2 border-2 border-gray-300 rounded-lg bg-white text-gray-900">
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <Input label="Precio unitario" type="number" min={0} step="0.01" inputMode="decimal" placeholder="0.00" value={form.unitPrice} onChange={(e) => set({ unitPrice: e.target.value })} />
            <Input label="Código interno (se completa solo)" maxLength={40} autoComplete="off" value={form.code} onChange={(e) => set({ code: e.target.value })} />
            {extra('genericName', 'Producto genérico (para agrupar)')}
            {extra('color', 'Color')}
            {extra('size', 'Tamaño')}
            {extra('model', 'Modelo')}
            <div className="md:col-span-2">
              <label htmlFor="quick-image" className="mb-1.5 block text-sm font-semibold text-gray-900">Foto</label>
              <input
                id="quick-image"
                type="file"
                accept="image/*"
                className="w-full text-sm text-gray-700"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) resizeImage(file).then((image) => set({ image })).catch((err) => notify(err.message, 'warning'));
                }}
              />
              {form.image && (
                <div className="mt-2 flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.image} alt="Vista previa" className="size-20 rounded-lg border border-gray-300 object-cover" />
                  <button type="button" onClick={() => set({ image: '' })} className="text-xs text-red-600 hover:underline">Quitar foto</button>
                </div>
              )}
            </div>
          </div>
        </details>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={saving}>Guardar y agregar otro</Button>
          <Button type="button" variant="secondary" disabled={saving} onClick={() => save(false)}>Guardar y cerrar</Button>
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
        </div>
      </form>
    </Card>
  );
}
