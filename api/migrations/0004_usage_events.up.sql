-- Eventos de uso anónimos para el dashboard (specs 1.4 y 2.9).
-- No se guardan datos personales: solo tipo de evento y carga agregable.

CREATE TABLE usage_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::JSONB
        CHECK (jsonb_typeof(payload) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX usage_events_type_created_idx
    ON usage_events (event_type, created_at DESC);
