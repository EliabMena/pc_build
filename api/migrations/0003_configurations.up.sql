-- Configuraciones guardadas sin cuenta (specs 1.4 y 2.3).
-- El identificador público permite compartir una configuración de solo lectura.

CREATE TABLE configurations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE configuration_components (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    configuration_id BIGINT NOT NULL
        REFERENCES configurations (id) ON DELETE CASCADE,
    category TEXT NOT NULL
        CHECK (category IN (
            'cpu', 'motherboard', 'memory', 'gpu',
            'case', 'psu', 'cooler', 'storage'
        )),
    component_id BIGINT NOT NULL REFERENCES components (id) ON DELETE RESTRICT,
    quantity SMALLINT NOT NULL DEFAULT 1 CHECK (quantity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (configuration_id, category, component_id)
);

-- Un espacio por categoría; almacenamiento admite varias unidades.
CREATE UNIQUE INDEX configuration_components_one_per_category_idx
    ON configuration_components (configuration_id, category)
    WHERE category <> 'storage';

CREATE INDEX configuration_components_component_idx
    ON configuration_components (component_id);
