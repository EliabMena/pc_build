-- Benchmarks de FPS y puntajes de rendimiento (specs 1.4 y 1.6).
-- Los registros sospechosos o contradictorios se marcan; nunca se borran.

CREATE TABLE games (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    steam_app_id BIGINT UNIQUE,
    requirements JSONB NOT NULL DEFAULT '{}'::JSONB
        CHECK (jsonb_typeof(requirements) = 'object'),
    source_id BIGINT REFERENCES data_sources (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX games_name_lower_idx ON games (lower(name));

CREATE TABLE fps_benchmarks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    gpu_id BIGINT NOT NULL REFERENCES components (id) ON DELETE CASCADE,
    cpu_id BIGINT REFERENCES components (id) ON DELETE SET NULL,
    game_id BIGINT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    resolution TEXT NOT NULL,
    quality TEXT NOT NULL,
    -- Rango obligatorio (spec 1.4). Un punto se guarda con mínimo = máximo;
    -- nunca se inventa un promedio ni se omite un extremo.
    fps_min NUMERIC(7, 2) NOT NULL CHECK (fps_min > 0),
    fps_max NUMERIC(7, 2) NOT NULL CHECK (fps_max > 0),
    source_id BIGINT NOT NULL REFERENCES data_sources (id) ON DELETE RESTRICT,
    measurement_type TEXT NOT NULL
        CHECK (measurement_type IN ('measured', 'estimated')),
    recorded_at DATE,
    is_suspicious BOOLEAN NOT NULL DEFAULT FALSE,
    issue_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (fps_min <= fps_max)
);

CREATE INDEX fps_benchmarks_lookup_idx
    ON fps_benchmarks (gpu_id, game_id, resolution, quality);
CREATE INDEX fps_benchmarks_cpu_idx ON fps_benchmarks (cpu_id);

CREATE TABLE performance_scores (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    component_id BIGINT NOT NULL REFERENCES components (id) ON DELETE CASCADE,
    benchmark TEXT NOT NULL,
    score NUMERIC(12, 3) NOT NULL CHECK (score >= 0),
    source_id BIGINT NOT NULL REFERENCES data_sources (id) ON DELETE RESTRICT,
    measurement_type TEXT NOT NULL
        CHECK (measurement_type IN ('measured', 'estimated')),
    recorded_at DATE,
    is_suspicious BOOLEAN NOT NULL DEFAULT FALSE,
    issue_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (component_id, benchmark, source_id)
);
