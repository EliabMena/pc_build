-- Revierte 0005: vuelve al modelo anterior a los ajustes del informe 1.2.
-- Los datos que no caben en los dominios anteriores pasan a NULL (desconocido).

-- 10. Conectores.
ALTER TABLE component_power_connectors
    DROP CONSTRAINT component_power_connectors_type_not_blank_check;

-- 9. Almacenamiento.
ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_form_factor_check;
UPDATE storage_specs SET form_factor = NULL
    WHERE form_factor IS NOT NULL
      AND form_factor NOT IN ('m2', '2.5');
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN ('m2', '2.5'));

ALTER TABLE storage_specs DROP CONSTRAINT storage_specs_interface_check;
UPDATE storage_specs SET interface = NULL
    WHERE interface IS NOT NULL
      AND interface NOT IN ('sata', 'nvme');
ALTER TABLE storage_specs
    ADD CONSTRAINT storage_specs_interface_check
        CHECK (interface IS NULL OR interface IN ('sata', 'nvme'));

-- 8. Cooler: vuelve la lista no nula con valor por defecto vacío.
ALTER TABLE cooler_specs DROP CONSTRAINT cooler_specs_supported_sockets_check;
UPDATE cooler_specs SET supported_sockets = '{}'::TEXT[]
    WHERE supported_sockets IS NULL;
ALTER TABLE cooler_specs
    ALTER COLUMN supported_sockets SET DEFAULT '{}'::TEXT[];
ALTER TABLE cooler_specs ALTER COLUMN supported_sockets SET NOT NULL;
ALTER TABLE cooler_specs RENAME COLUMN air_height_mm TO height_mm;

-- 7. Fuente.
ALTER TABLE psu_specs DROP CONSTRAINT psu_specs_efficiency_not_blank_check;

-- 6. Gabinete.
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

-- 4. RAM.
ALTER TABLE memory_specs RENAME COLUMN lighting TO rgb;
ALTER TABLE memory_specs DROP CONSTRAINT memory_specs_memory_type_check;
UPDATE memory_specs SET memory_type = NULL
    WHERE memory_type IS NOT NULL
      AND memory_type NOT IN ('ddr4', 'ddr5');
ALTER TABLE memory_specs
    ADD CONSTRAINT memory_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5'));

-- 3. Placa madre.
ALTER TABLE motherboard_specs
    DROP CONSTRAINT motherboard_specs_socket_not_blank_check;

ALTER TABLE motherboard_specs DROP CONSTRAINT motherboard_specs_form_factor_check;
UPDATE motherboard_specs SET form_factor = CASE
        WHEN form_factor = 'micro_atx' THEN 'matx'
        WHEN form_factor = 'mini_itx' THEN 'itx'
        WHEN form_factor = 'atx' THEN 'atx'
        ELSE NULL
    END
    WHERE form_factor IS NOT NULL
      AND form_factor NOT IN ('atx', 'matx', 'itx');
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_form_factor_check
        CHECK (form_factor IS NULL OR form_factor IN ('atx', 'matx', 'itx'));

ALTER TABLE motherboard_specs
    DROP CONSTRAINT motherboard_specs_memory_type_check;
UPDATE motherboard_specs SET memory_type = NULL
    WHERE memory_type IS NOT NULL
      AND memory_type NOT IN ('ddr4', 'ddr5');
ALTER TABLE motherboard_specs
    ADD CONSTRAINT motherboard_specs_memory_type_check
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5'));

-- 2. CPU: vuelve el booleano original.
ALTER TABLE cpu_specs DROP CONSTRAINT cpu_specs_socket_not_blank_check;
ALTER TABLE cpu_specs DROP CONSTRAINT cpu_specs_integrated_graphics_check;
ALTER TABLE cpu_specs DROP COLUMN integrated_graphics;
ALTER TABLE cpu_specs ADD COLUMN integrated_graphics BOOLEAN;

-- 1. Fuente de datos.
ALTER TABLE data_sources DROP CONSTRAINT data_sources_text_not_blank_check;
ALTER TABLE data_sources
    DROP CONSTRAINT data_sources_license_verification_check;
UPDATE data_sources SET license_verification = 'unverified'
    WHERE license_verification = 'partial';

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
        USING CASE
            WHEN license_obligations IS NULL
                 OR cardinality(license_obligations) = 0 THEN NULL
            ELSE license_obligations[1]
        END;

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
