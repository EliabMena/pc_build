-- Catálogo (spec 1.4): fuentes, componentes, especificaciones, alias y reglas 3D.
-- Los campos de especificación admiten NULL: un dato faltante es "no verificable",
-- nunca cero ni un valor inventado.

CREATE TABLE data_sources (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    origin_url TEXT NOT NULL,
    license TEXT NOT NULL,
    license_obligation TEXT,
    license_status TEXT NOT NULL DEFAULT 'unverified'
        CHECK (license_status IN ('verified', 'unverified')),
    content_hash TEXT,
    source_version TEXT,
    downloaded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE components (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category TEXT NOT NULL
        CHECK (category IN (
            'cpu', 'motherboard', 'memory', 'gpu',
            'case', 'psu', 'cooler', 'storage'
        )),
    brand TEXT NOT NULL,
    name TEXT NOT NULL,
    reference_price NUMERIC(12, 2)
        CHECK (reference_price IS NULL OR reference_price >= 0),
    -- Se asigna en 1.7 con model_key_rules; hasta entonces puede quedar NULL.
    model_key TEXT,
    source_id BIGINT NOT NULL REFERENCES data_sources (id) ON DELETE RESTRICT,
    source_record_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source_id, source_record_id)
);

CREATE INDEX components_category_idx ON components (category);
CREATE INDEX components_brand_idx ON components (brand);
CREATE INDEX components_name_lower_idx ON components (lower(name));
CREATE INDEX components_model_key_idx ON components (model_key);

CREATE TABLE cpu_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    socket TEXT,
    tdp_w INTEGER CHECK (tdp_w IS NULL OR tdp_w > 0),
    integrated_graphics BOOLEAN
);

CREATE TABLE motherboard_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    socket TEXT,
    memory_type TEXT
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5')),
    form_factor TEXT
        CHECK (form_factor IS NULL OR form_factor IN ('atx', 'matx', 'itx')),
    memory_slots SMALLINT CHECK (memory_slots IS NULL OR memory_slots > 0),
    max_memory_gb INTEGER CHECK (max_memory_gb IS NULL OR max_memory_gb > 0),
    m2_slots SMALLINT CHECK (m2_slots IS NULL OR m2_slots >= 0),
    sata_ports SMALLINT CHECK (sata_ports IS NULL OR sata_ports >= 0)
);

CREATE TABLE memory_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    memory_type TEXT
        CHECK (memory_type IS NULL OR memory_type IN ('ddr4', 'ddr5')),
    -- Cantidad de módulos y capacidad total del kit, tal como los publica la fuente.
    module_count SMALLINT CHECK (module_count IS NULL OR module_count > 0),
    capacity_gb INTEGER CHECK (capacity_gb IS NULL OR capacity_gb > 0),
    speed_mhz INTEGER CHECK (speed_mhz IS NULL OR speed_mhz > 0),
    rgb BOOLEAN
);

CREATE TABLE gpu_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    -- Fabricante del chip (NVIDIA, AMD, Intel); la marca ensambladora va en components.brand.
    chip_brand TEXT,
    length_mm INTEGER CHECK (length_mm IS NULL OR length_mm > 0),
    tdp_w INTEGER CHECK (tdp_w IS NULL OR tdp_w > 0)
);

CREATE TABLE case_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    supported_motherboard_formats TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    max_gpu_length_mm INTEGER
        CHECK (max_gpu_length_mm IS NULL OR max_gpu_length_mm > 0),
    max_cooler_height_mm INTEGER
        CHECK (max_cooler_height_mm IS NULL OR max_cooler_height_mm > 0),
    supported_radiator_sizes_mm INTEGER[] NOT NULL DEFAULT '{}'::INTEGER[]
);

CREATE TABLE psu_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    wattage_w INTEGER CHECK (wattage_w IS NULL OR wattage_w > 0),
    efficiency_certification TEXT
);

CREATE TABLE cooler_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    cooler_type TEXT
        CHECK (cooler_type IS NULL OR cooler_type IN ('air', 'liquid')),
    height_mm INTEGER CHECK (height_mm IS NULL OR height_mm > 0),
    radiator_size_mm INTEGER
        CHECK (radiator_size_mm IS NULL OR radiator_size_mm > 0),
    supported_sockets TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
);

CREATE TABLE storage_specs (
    component_id BIGINT PRIMARY KEY REFERENCES components (id) ON DELETE CASCADE,
    interface TEXT
        CHECK (interface IS NULL OR interface IN ('sata', 'nvme')),
    form_factor TEXT
        CHECK (form_factor IS NULL OR form_factor IN ('m2', '2.5'))
);

-- Conectores de energía que pide una GPU o que ofrece una fuente.
CREATE TABLE component_power_connectors (
    component_id BIGINT NOT NULL REFERENCES components (id) ON DELETE CASCADE,
    connector_type TEXT NOT NULL,
    quantity SMALLINT NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (component_id, connector_type)
);

-- Nombres alternativos normalizados (spec 1.3).
CREATE TABLE component_aliases (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    component_id BIGINT NOT NULL REFERENCES components (id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    normalized_alias TEXT NOT NULL,
    source_id BIGINT REFERENCES data_sources (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (normalized_alias, source_id)
);

CREATE INDEX component_aliases_component_idx ON component_aliases (component_id);

-- Reglas de asignación de modelo 3D, editables sin tocar código (spec 1.7).
CREATE TABLE model_key_rules (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category TEXT NOT NULL
        CHECK (category IN (
            'cpu', 'motherboard', 'memory', 'gpu',
            'case', 'psu', 'cooler', 'storage'
        )),
    priority INTEGER NOT NULL CHECK (priority >= 0),
    condition JSONB NOT NULL DEFAULT '{}'::JSONB
        CHECK (jsonb_typeof(condition) = 'object'),
    model_key TEXT NOT NULL,
    is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (category, priority)
);

CREATE UNIQUE INDEX model_key_rules_fallback_idx
    ON model_key_rules (category)
    WHERE is_fallback;
