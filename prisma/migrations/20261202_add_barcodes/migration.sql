-- Códigos de barras y de fabricante en campos propios (texto)
ALTER TABLE "InventoryItem"
  ADD COLUMN "barcode" TEXT,
  ADD COLUMN "boxBarcode" TEXT,
  ADD COLUMN "factoryCode" TEXT;

CREATE INDEX "InventoryItem_barcode_idx" ON "InventoryItem"("barcode");
CREATE INDEX "InventoryItem_boxBarcode_idx" ON "InventoryItem"("boxBarcode");

-- Recupera los códigos que las importaciones anteriores dejaron en el código interno o en la descripción
UPDATE "InventoryItem" SET
  "barcode" = COALESCE(substring("code" from '^[0-9]{8,14}$'), substring("description" from 'Barras: ([0-9]{8,14})')),
  "factoryCode" = NULLIF(btrim(substring("description" from 'Código: ([^·]+)')), '');
