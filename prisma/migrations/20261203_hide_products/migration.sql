-- Permite retirar del catálogo productos con historial sin romper solicitudes ni despachos
ALTER TABLE "InventoryItem" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
