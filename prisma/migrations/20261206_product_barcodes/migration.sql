-- Varios códigos de barras por producto (de la unidad o de la caja)
CREATE TABLE "ProductBarcode" (
    "id" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductBarcode_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductBarcode_kind_valid" CHECK ("kind" IN ('unit', 'box'))
);

CREATE UNIQUE INDEX "ProductBarcode_inventoryItemId_code_key" ON "ProductBarcode"("inventoryItemId", "code");
CREATE INDEX "ProductBarcode_code_idx" ON "ProductBarcode"("code");

ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Solo la aplicación accede a los datos (en Supabase, la API web queda cerrada)
ALTER TABLE "ProductBarcode" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "ProductBarcode" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "ProductBarcode" FROM authenticated';
  END IF;
END $$;
