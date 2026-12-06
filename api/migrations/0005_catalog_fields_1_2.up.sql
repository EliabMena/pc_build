-- Ajustes del modelo de datos según el informe 1.2 y la fuente de 1.1 (spec 1.4).
--
-- - `data_sources` usa los mismos campos que `datos/fuentes.json` (spec 1.1).
-- - Gráficos integrados del CPU: la fuente declara un modelo (texto). Un vacío
--   significa desconocido, nunca "sin gráficos"; por eso deja de ser BOOLEAN.
-- - Listas de compatibilidad: NULL = desconocido. Nunca '{}' (vacío semántico).
-- - Los dominios de categoría cubren los valores del catálogo congelado que
--   audita 1.2; el mapeo a estos códigos lo aplica la carga (1.5).
-- - Todo texto opcional ausente queda NULL: se prohíben las cadenas vacías.
-- - FPS: el rango obligatorio ya lo fija 0002; aquí solo se mantiene.

-- 1. Fuente de datos: mismos campos que `datos/fuentes.json`.
ALTER TABLE data_sources RENAME COLUMN origin_url TO source_url;
ALTER TABLE data_sources RENAME COLUMN license_obligation TO license_obligations;
ALTER TABLE data_sources RENAME COLUMN license_status TO license_verification;
ALTER TABLE data_sources RENAME COLUMN content_hash TO hash;
ALTER TABLE data_sources RENAME COLUMN source_version TO version;

ALTER TABLE data_sources
    ALTER COLUMN license_obligations TYPE TEXT[]
        USING CASE
            WHEN license_obligations IS NULL THEN NULL
            ELSE ARRAY[license_obligations]
        END;

ALTER TABLE data_sources DROP CONSTRAINT data_sources_license_status_check;

ALTER TABLE data_sources
    ADD COLUMN state TEXT,
    ADD COLUMN format TEXT,
    ADD COLUMN registered_at TIMESTAMPTZ,
    ADD COLUMN license_detail TEXT,
    ADD COLUMN license_url TEXT,
    ADD COLUMN license_observed TEXT,
    ADD COLUMN license_observed_url TEXT,
    ADD COLUMN approved_for_load BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN hash_algorithm TEXT NOT NULL DEFAULT 'sha256',
    ADD COLUMN hash_scope TEXT,
    ADD COLUMN path TEXT,
    ADD COLUMN commit_sha TEXT,
    ADD COLUMN notes TEXT,
    ADD COLUMN reason TEXT;

ALTER TABLE data_sources
    ADD CONSTRAINT data_sources_license_verification_check
        CHECK (license_verification IN ('unverified', 'partial', 'verified')),
    ADD CONSTRAINT data_sources_text_not_blank_check CHECK (
        (state IS NULL OR btrim(state) <> '')
        AND (format IS NULL OR btrim(format) <> '')
        AND (license_detail IS NULL OR btrim(license_detail) <> '')
        AND (license_url IS NULL OR btrim(license_url) <> '')
        AND (license_observed IS NULL OR btrim(license_observed) <> '')
        AND (license_observed_url IS NULL OR btrim(license_observed_url) <> '')
        AND (hash IS NULL OR btrim(hash) <> '')
        AND (hash_algorithm IS NULL OR btrim(hash_algorithm) <> '')
        AND (hash_scope IS NULL OR btrim(hash_scope) <> '')
        AND (path IS NULL OR btrim(path) <> '')
        AND (commit_sha IS NULL OR btrim(commit_sha) <> '')
        AND (version IS NULL OR btrim(version) <> '')
        AND (notes IS NULL OR btrim(notes) <> '')
        AND (reason IS NULL OR btrim(reason) <> '')
        AND (
            license_obligations IS NULL
            OR (
                array_position(license_obligations, NULL::TEXT) IS NULL
                AND NOT ('' = ANY (license_obligations))
            )
        )
    );

-- 2. CPU: el modelo de gráficos integrados es texto; vacío = desconocido.
-- No se descarta el booleano: `true`/`false` se conservan como texto y NULL
-- sigue NULL. Así los datos previos sobreviven la subida y la bajada.
ALTER TABLE cpu_specs
    ALTER COLUMN integrated_graphics TYPE TEXT
        USING CASE
            WHEN integrated_graphics IS NULL THEN NULL
            WHEN integrated_graphics THEN 'true'
            ELSE 'false'
        END;
ALTER TABLE cpu_specs
    ADD CONSTRAINT cpu_specs_integrated_graphics_check
        CHECK (integrated_graphics IS NULL OR btrim(integrated_graphics) <> ''),
    ADD CONSTRAINT cpu_specs_socket_not_blank_check
        CHECK (socket IS NULL OR btrim(socket) <> '');

-- 3. Placa madre: DDR3/DDR4/DDR5 y los formatos que declara la fuente.
ALTER TABLE motherboard_specs DROP CONSTRAINT motherboard_specs_memory_type_check;
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN ('ddr3', 'ddr4', 'ddr5'));

ALTER TABLE motherboard_specs DROP CONSTRAINT motherboard_specs_form_factor_check;
-- Normaliza los valores de la versión anterior. No hay ELSE NULL: un valor
-- inesperado hace fallar la migración (transacción completa) en vez de perderse.
UPDATE motherboard_specs SET form_factor = 'micro_atx' WHERE form_factor = 'matx';
UPDATE motherboard_specs SET form_factor = 'mini_itx' WHERE form_factor = 'itx';
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN (
            'atx', 'micro_atx', 'mini_itx', 'eatx', 'xl_atx',
            'ssi_eeb', 'thin_mini_itx', 'ssi_ceb', 'hptx',
            'mini_dtx', 'flex_atx'
        ));

ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_socket_not_blank_check
        CHECK (socket IS NULL OR btrim(socket) <> '');

-- 4. RAM: `speed[0]` = 2→DDR2 … 5→DDR5; iluminación como presencia.
ALTER TABLE memory_specs DROP CONSTRAINT memory_specs_memory_type_check;
ALTER TABLE memory_specs
    ADD CONSTRAINT memory_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN (
            'ddr2', 'ddr3', 'ddr4', 'ddr5'
        ));

ALTER TABLE memory_specs RENAME COLUMN rgb TO lighting;

-- 5. GPU: fabricante del chip (no la marca ensambladora) y consumo.
ALTER TABLE gpu_specs RENAME COLUMN chip_brand TO chip_manufacturer;
ALTER TABLE gpu_specs RENAME COLUMN tdp_w TO power_consumption_w;
ALTER TABLE gpu_specs
    ADD CONSTRAINT gpu_specs_chip_manufacturer_check
        CHECK (
            chip_manufacturer IS NULL
            OR chip_manufacturer IN ('nvidia', 'amd', 'intel')
        );

-- 6. Gabinete: listas de compatibilidad desconocidas como NULL, no '{}'.
ALTER TABLE case_specs
    RENAME COLUMN supported_motherboard_formats
    TO supported_motherboard_form_factors;
ALTER TABLE case_specs
    RENAME COLUMN supported_radiator_sizes_mm TO supported_radiators_mm;

ALTER TABLE case_specs
    ALTER COLUMN supported_motherboard_form_factors DROP DEFAULT;
ALTER TABLE case_specs
    ALTER COLUMN supported_motherboard_form_factors DROP NOT NULL;
ALTER TABLE case_specs
    ALTER COLUMN supported_radiators_mm DROP DEFAULT;
ALTER TABLE case_specs
    ALTER COLUMN supported_radiators_mm DROP NOT NULL;

-- '{}' no puede significar "desconocido": pasa a NULL.
UPDATE case_specs SET supported_motherboard_form_factors = NULL
    WHERE supported_motherboard_form_factors = '{}'::TEXT[];
UPDATE case_specs SET supported_radiators_mm = NULL
    WHERE supported_radiators_mm = '{}'::INTEGER[];

ALTER TABLE case_specs
    ADD CONSTRAINT case_specs_supported_form_factors_check CHECK (
        supported_motherboard_form_factors IS NULL
        OR (
            cardinality(supported_motherboard_form_factors) > 0
            AND array_position(
                supported_motherboard_form_factors, NULL::TEXT
            ) IS NULL
            AND supported_motherboard_form_factors <@ ARRAY[
                'atx', 'micro_atx', 'mini_itx', 'eatx', 'xl_atx',
                'ssi_eeb', 'thin_mini_itx', 'ssi_ceb', 'hptx',
                'mini_dtx', 'flex_atx'
            ]::TEXT[]
        )
    ),
    ADD CONSTRAINT case_specs_supported_radiators_check CHECK (
        supported_radiators_mm IS NULL
        OR (
            cardinality(supported_radiators_mm) > 0
            AND array_position(supported_radiators_mm, NULL::INTEGER) IS NULL
            AND 0 < ALL (supported_radiators_mm)
        )
    );

-- 7. Fuente: la certificación vacía queda NULL, nunca cadena vacía.
ALTER TABLE psu_specs
    ADD CONSTRAINT psu_specs_efficiency_not_blank_check
        CHECK (
            efficiency_certification IS NULL
            OR btrim(efficiency_certification) <> ''
        );

-- 8. Cooler: altura de aire con su nombre del informe; sockets como NULL.
ALTER TABLE cooler_specs RENAME COLUMN height_mm TO air_height_mm;
ALTER TABLE cooler_specs ALTER COLUMN supported_sockets DROP DEFAULT;
ALTER TABLE cooler_specs ALTER COLUMN supported_sockets DROP NOT NULL;
-- '{}' no puede significar "desconocido": pasa a NULL.
UPDATE cooler_specs SET supported_sockets = NULL
    WHERE supported_sockets = '{}'::TEXT[];
ALTER TABLE cooler_specs
    ADD CONSTRAINT cooler_specs_supported_sockets_check CHECK (
        supported_sockets IS NULL
        OR (
            cardinality(supported_sockets) > 0
            AND array_position(supported_sockets, NULL::TEXT) IS NULL
            AND NOT ('' = ANY (supported_sockets))
        )
    );

-- 9. Almacenamiento: dominio normalizado de interfaz y formato.
ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_interface_check;
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_interface_check
        CHECK (interface IS NULL OR interface IN (
            'sata', 'nvme', 'sas', 'pcie', 'msata', 'u2', 'pata'
        ));

ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_form_factor_check;
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN (
            'm2', '2.5', '3.5', 'msata', 'pcie'
        ));

-- 10. Conectores: el tipo no puede ser una cadena vacía.
ALTER TABLE component_power_connectors
    ADD CONSTRAINT component_power_connectors_type_not_blank_check
        CHECK (btrim(connector_type) <> '');
