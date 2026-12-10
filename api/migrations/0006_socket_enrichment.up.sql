CREATE TABLE socket_enrichment (
    component_id BIGINT PRIMARY KEY REFERENCES cpu_specs (component_id) ON DELETE CASCADE,
    socket TEXT NOT NULL CHECK (length(trim(socket)) > 0),
    rule_id TEXT NOT NULL CHECK (length(trim(rule_id)) > 0),
    source TEXT NOT NULL CHECK (length(trim(source)) > 0),
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
