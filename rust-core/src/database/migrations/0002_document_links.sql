-- Finds the documents made from a document (purchase order -> bills, estimate -> invoice,
-- invoice -> returns) without scanning the whole table.
CREATE INDEX IF NOT EXISTS ix_documents_reference ON documents (reference_id) WHERE reference_id IS NOT NULL;
