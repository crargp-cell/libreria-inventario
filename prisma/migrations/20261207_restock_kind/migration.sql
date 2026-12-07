-- Una entrada puede ser un restock (ingreso) o una devolución
ALTER TABLE "RestockRequest" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'restock';
ALTER TABLE "RestockRequest" ADD CONSTRAINT "RestockRequest_kind_valid" CHECK ("kind" IN ('restock', 'devolucion'));
