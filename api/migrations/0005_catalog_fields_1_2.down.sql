-- Revierte 0005: vuelve al modelo anterior a los ajustes del informe 1.2.
--
-- Antes de alterar nada comprueba que los datos actuales quepan en el esquema
-- anterior. Si algún valor no es representable, aborta la transacción completa
-- con un error explícito: nunca convierte datos válidos en NULL ni descarta
-- valores en silencio. Los NULL (faltante no verificable) se conservan.

DO $$
DECLARE
    columnas_con_datos TEXT;
BEGIN
    -- `data_sources` gana columnas con la subida. Si alguna conserva datos
    -- (los valores por defecto FALSE/'sha256' no cuentan), la bajada las
    -- eliminaría en silencio: se aborta la transacción completa y se dejan
    -- intactos tanto el esquema como los metadatos.
    SELECT string_agg(DISTINCT campo, ', ' ORDER BY campo)
    INTO columnas_con_datos
    FROM (
        SELECT 'state' AS campo FROM data_sources WHERE state IS NOT NULL
        UNION ALL
        SELECT 'format' FROM data_sources WHERE format IS NOT NULL
        UNION ALL
        SELECT 'registered_at' FROM data_sources
            WHERE registered_at IS NOT NULL
        UNION ALL
        SELECT 'license_detail' FROM data_sources
            WHERE license_detail IS NOT NULL
        UNION ALL
        SELECT 'license_url' FROM data_sources
            WHERE license_url IS NOT NULL
        UNION ALL
        SELECT 'license_observed' FROM data_sources
            WHERE license_observed IS NOT NULL
        UNION ALL
        SELECT 'license_observed_url' FROM data_sources
            WHERE license_observed_url IS NOT NULL
        UNION ALL
        SELECT 'approved_for_load' FROM data_sources
            WHERE approved_for_load IS DISTINCT FROM FALSE
        UNION ALL
        SELECT 'hash_algorithm' FROM data_sources
            WHERE hash_algorithm IS DISTINCT FROM 'sha256'
        UNION ALL
        SELECT 'hash_scope' FROM data_sources WHERE hash_scope IS NOT NULL
        UNION ALL
        SELECT 'path' FROM data_sources WHERE path IS NOT NULL
        UNION ALL
        SELECT 'commit_sha' FROM data_sources WHERE commit_sha IS NOT NULL
        UNION ALL
        SELECT 'notes' FROM data_sources WHERE notes IS NOT NULL
        UNION ALL
        SELECT 'reason' FROM data_sources WHERE reason IS NOT NULL
    ) AS afectadas;

    IF columnas_con_datos IS NOT NULL THEN
        RAISE EXCEPTION 'no se puede revertir 0005: data_sources contiene datos en columnas que la reversión eliminaría: %', columnas_con_datos
            USING HINT = 'Guarde o exporte esos metadatos antes de revertir; no se borran en silencio.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM cpu_specs
        WHERE integrated_graphics IS NOT NULL
          AND lower(integrated_graphics) NOT IN ('true', 'false')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: cpu_specs.integrated_graphics contiene modelos de texto no representables como BOOLEAN'
            USING HINT = 'Corrija o vacíe esos valores antes de revertir.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM motherboard_specs
        WHERE form_factor IS NOT NULL
          AND form_factor NOT IN ('atx', 'micro_atx', 'mini_itx')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: motherboard_specs.form_factor contiene valores fuera del dominio anterior'
            USING HINT = 'Los únicos valores reversibles son atx, micro_atx y mini_itx.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM motherboard_specs
        WHERE memory_type IS NOT NULL
          AND memory_type NOT IN ('ddr4', 'ddr5')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: motherboard_specs.memory_type contiene valores fuera del dominio anterior'
            USING HINT = 'El dominio anterior solo admite ddr4 y ddr5.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM memory_specs
        WHERE memory_type IS NOT NULL
          AND memory_type NOT IN ('ddr4', 'ddr5')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: memory_specs.memory_type contiene valores fuera del dominio anterior'
            USING HINT = 'El dominio anterior solo admite ddr4 y ddr5.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM storage_specs
        WHERE interface IS NOT NULL
          AND interface NOT IN ('sata', 'nvme')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: storage_specs.interface contiene valores fuera del dominio anterior'
            USING HINT = 'El dominio anterior solo admite sata y nvme.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM storage_specs
        WHERE form_factor IS NOT NULL
          AND form_factor NOT IN ('m2', '2.5')
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: storage_specs.form_factor contiene valores fuera del dominio anterior'
            USING HINT = 'El dominio anterior solo admite m2 y 2.5.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM data_sources
        WHERE license_verification = 'partial'
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: data_sources.license_verification contiene partial, ausente en el dominio anterior'
            USING HINT = 'El dominio anterior solo admite verified y unverified.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM data_sources
        WHERE license_obligations IS NOT NULL
          AND cardinality(license_obligations) <> 1
    ) THEN
        RAISE EXCEPTION 'no se puede revertir 0005: data_sources.license_obligations no es un único valor'
            USING HINT = 'El esquema anterior guarda una sola obligación de licencia.';
    END IF;
END
$$;

-- 10. Conectores.
ALTER TABLE component_power_connectors
    DROP CONSTRAINT component_power_connectors_type_not_blank_check;

-- 9. Almacenamiento: los valores ya se validaron como reversibles.
ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_form_factor_check;
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN ('m2', '2.5'));

ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_interface_check;
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_interface_check
        CHECK (interface IS NULL OR interface IN ('sata', 'nvme'));

-- 8. Cooler: vuelve la lista no nula. NULL (desconocido) usa el valor neutro
-- que el esquema anterior exigía; al subir de nuevo vuelve a NULL.
ALTER TABLE cooler_specs DROP CONSTRAINT cooler_specs_supported_sockets_check;
UPDATE cooler_specs SET supported_sockets = '{}'::TEXT[]
    WHERE supported_sockets IS NULL;
ALTER TABLE cooler_specs
    ALTER COLUMN supported_sockets SET DEFAULT '{}'::TEXT[];
ALTER TABLE cooler_specs ALTER COLUMN supported_sockets SET NOT NULL;
ALTER TABLE cooler_specs RENAME COLUMN air_height_mm TO height_mm;

-- 7. Fuente.
ALTER TABLE psu_specs DROP CONSTRAINT psu_specs_efficiency_not_blank_check;

-- 6. Gabinete: NULL (desconocido) usa '{}', el neutro del esquema anterior.
ALTER TABLE case_specs DROP CONSTRAINT case_specs_supported_radiators_check;
ALTER TABLE case_specs DROP CONSTRAINT case_specs_supported_form_factors_check;
UPDATE case_specs SET supported_radiators_mm = '{}'::INTEGER[]
    WHERE supported_radiators_mm IS NULL;
UPDATE case_specs SET supported_motherboard_form_factors = '{}'::TEXT[]
    WHERE supported_motherboard_form_factors IS NULL;
ALTER TABLE case_specs
    ALTER COLUMN supported_radiators_mm SET DEFAULT '{}'::INTEGER[];
ALTER TABLE case_specs ALTER COLUMN supported_radiators_mm SET NOT NULL;
ALTER TABLE case_specs
    ALTER COLUMN supported_motherboard_form_factors
    SET DEFAULT '{}'::TEXT[];
ALTER TABLE case_specs
    ALTER COLUMN supported_motherboard_form_factors SET NOT NULL;
ALTER TABLE case_specs
    RENAME COLUMN supported_radiators_mm TO supported_radiator_sizes_mm;
ALTER TABLE case_specs
    RENAME COLUMN supported_motherboard_form_factors
    TO supported_motherboard_formats;

-- 5. GPU.
ALTER TABLE gpu_specs DROP CONSTRAINT gpu_specs_chip_manufacturer_check;
ALTER TABLE gpu_specs RENAME COLUMN power_consumption_w TO tdp_w;
ALTER TABLE gpu_specs RENAME COLUMN chip_manufacturer TO chip_brand;

-- 4. RAM: los valores ya se validaron como reversibles.
ALTER TABLE memory_specs RENAME COLUMN lighting TO rgb;
ALTER TABLE memory_specs DROP CONSTRAINT memory_specs_memory_type_check;
ALTER TABLE memory_specs
    ADD CONSTRAINT memory_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5'));

-- 3. Placa madre: solo se traducen los formatos equivalentes; el resto ya se
-- rechazó arriba.
ALTER TABLE motherboard_specs
    DROP CONSTRAINT motherboard_specs_socket_not_blank_check;

ALTER TABLE motherboard_specs DROP CONSTRAINT motherboard_specs_form_factor_check;
UPDATE motherboard_specs SET form_factor = 'matx' WHERE form_factor = 'micro_atx';
UPDATE motherboard_specs SET form_factor = 'itx' WHERE form_factor = 'mini_itx';
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN ('atx', 'matx', 'itx'));

ALTER TABLE motherboard_specs
    DROP CONSTRAINT motherboard_specs_memory_type_check;
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5'));

-- 2. CPU: vuelve el booleano original conservando true/false/NULL.
ALTER TABLE cpu_specs DROP CONSTRAINT cpu_specs_socket_not_blank_check;
ALTER TABLE cpu_specs DROP CONSTRAINT cpu_specs_integrated_graphics_check;
ALTER TABLE cpu_specs
    ALTER COLUMN integrated_graphics TYPE BOOLEAN
        USING integrated_graphics::BOOLEAN;

-- 1. Fuente de datos.
ALTER TABLE data_sources DROP CONSTRAINT data_sources_text_not_blank_check;
ALTER TABLE data_sources
    DROP CONSTRAINT data_sources_license_verification_check;

ALTER TABLE data_sources
    DROP COLUMN reason,
    DROP COLUMN notes,
    DROP COLUMN commit_sha,
    DROP COLUMN path,
    DROP COLUMN hash_scope,
    DROP COLUMN hash_algorithm,
    DROP COLUMN approved_for_load,
    DROP COLUMN license_observed_url,
    DROP COLUMN license_observed,
    DROP COLUMN license_url,
    DROP COLUMN license_detail,
    DROP COLUMN registered_at,
    DROP COLUMN format,
    DROP COLUMN state;

ALTER TABLE data_sources
    ALTER COLUMN license_obligations TYPE TEXT
        USING license_obligations[1];

ALTER TABLE data_sources RENAME COLUMN version TO source_version;
ALTER TABLE data_sources RENAME COLUMN hash TO content_hash;
ALTER TABLE data_sources
    RENAME COLUMN license_verification TO license_status;
ALTER TABLE data_sources
    RENAME COLUMN license_obligations TO license_obligation;
ALTER TABLE data_sources RENAME COLUMN source_url TO origin_url;

ALTER TABLE data_sources
    ADD CONSTRAINT data_sources_license_status_check
        CHECK (license_status IN ('verified', 'unverified'));
