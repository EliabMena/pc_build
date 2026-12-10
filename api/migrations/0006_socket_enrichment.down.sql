DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM socket_enrichment) THEN
        RAISE EXCEPTION 'No se puede eliminar la trazabilidad de sockets activos';
    END IF;
END $$;
DROP TABLE socket_enrichment;
