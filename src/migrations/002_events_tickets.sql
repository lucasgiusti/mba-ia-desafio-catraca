CREATE TABLE events (
  id           TEXT PRIMARY KEY,
  organizer_id TEXT NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL,
  venue        TEXT NOT NULL,
  starts_at    TIMESTAMPTZ NOT NULL,
  capacity     INTEGER NOT NULL CONSTRAINT events_capacity_check CHECK (capacity >= 1),
  price_cents  INTEGER NOT NULL CONSTRAINT events_price_check CHECK (price_cents > 0),
  status       TEXT NOT NULL DEFAULT 'draft'
               CONSTRAINT events_status_check CHECK (status IN ('draft','published','cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_events_organizer ON events(organizer_id, starts_at);
CREATE INDEX ix_events_status ON events(status, starts_at);

CREATE TABLE tickets (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id),
  code        TEXT NOT NULL CONSTRAINT tickets_code_key UNIQUE,
  status      TEXT NOT NULL
              CONSTRAINT tickets_status_check
              CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents INTEGER NOT NULL CONSTRAINT tickets_price_check CHECK (price_cents > 0),
  buyer_email TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id),
  channel     TEXT NOT NULL CONSTRAINT tickets_channel_check CHECK (channel IN ('storefront','partner')),
  checked_in  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_tickets_event_status ON tickets(event_id, status);
