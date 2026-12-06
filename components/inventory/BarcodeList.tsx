'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';

export interface ExtraBarcode {
  code: string;
  kind: 'unit' | 'box';
}

const MAX = 20;

/** Códigos de barras adicionales de un producto: de la unidad o de la caja/empaque. */
export function BarcodeList({ value, onChange }: { value: ExtraBarcode[]; onChange: (next: ExtraBarcode[]) => void }) {
  const update = (i: number, patch: Partial<ExtraBarcode>) => onChange(value.map((b, j) => (j === i ? { ...b, ...patch } : b)));

  return (
    <fieldset className="md:col-span-2">
      <legend className="mb-1.5 text-sm font-semibold text-gray-900">Otros códigos de barras (del producto o de la caja)</legend>
      {value.length === 0 && <p className="mb-2 text-sm text-gray-600">Si el producto tiene más de un código, agrégalos aquí.</p>}
      <ul className="space-y-2">
        {value.map((b, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <select
              aria-label={`Tipo del código ${i + 1}`}
              value={b.kind}
              onChange={(e) => update(i, { kind: e.target.value as ExtraBarcode['kind'] })}
              className="min-h-11 rounded-lg border-2 border-gray-300 bg-white px-3 text-gray-900"
            >
              <option value="unit">Producto</option>
              <option value="box">Caja</option>
            </select>
            <input
              aria-label={`Código adicional ${i + 1}`}
              value={b.code}
              maxLength={80}
              autoComplete="off"
              // El lector envía Enter al terminar el código: no debe guardar el formulario
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              onChange={(e) => update(i, { code: e.target.value })}
              className="min-h-11 min-w-0 flex-1 rounded-lg border-2 border-gray-300 bg-white px-3 text-gray-900 focus:border-[#1D4ED8] focus:outline-none"
            />
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="min-h-10 px-2 text-sm font-medium text-red-600 hover:underline">
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="secondary" className="mt-2" disabled={value.length >= MAX} onClick={() => onChange([...value, { code: '', kind: 'unit' }])}>
        + Añadir otro código
      </Button>
    </fieldset>
  );
}
