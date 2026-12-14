-- Samurai Dream Cup II: skema MVP 10 tabel.
-- Semua instant disimpan TIMESTAMPTZ; koneksi aplikasi memakai TimeZone=UTC.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- created_at tidak boleh berubah oleh update aplikasi.
  NEW.created_at := OLD.created_at;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE TABLE admin_users (
  id UUID PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  role SMALLINT NOT NULL CHECK (role IN (1, 2)),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  credential_version INTEGER NOT NULL DEFAULT 1 CHECK (credential_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE events (
  id UUID PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(150) NOT NULL UNIQUE,
  event_date DATE NOT NULL,
  registration_start TIMESTAMPTZ NOT NULL,
  registration_end TIMESTAMPTZ NOT NULL,
  early_bird_end TIMESTAMPTZ NOT NULL,
  age_reference_date DATE NOT NULL,
  payment_instructions TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (registration_start < early_bird_end AND early_bird_end <= registration_end)
);

CREATE TABLE dojos (
  id UUID PRIMARY KEY,
  dojo_code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  city VARCHAR(100) NOT NULL,
  coach_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(254) NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE event_categories (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id),
  code VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, code),
  -- Target composite FK agar kategori atlet selalu dari event yang sama.
  UNIQUE (id, event_id)
);

CREATE TABLE event_classes (
  id UUID PRIMARY KEY,
  event_category_id UUID NOT NULL REFERENCES event_categories(id),
  code VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  gender SMALLINT NOT NULL CHECK (gender IN (0, 1, 2)),
  min_age SMALLINT NOT NULL CHECK (min_age >= 0),
  max_age SMALLINT NULL,
  min_weight NUMERIC(5,2) NULL CHECK (min_weight IS NULL OR min_weight > 0),
  max_weight NUMERIC(5,2) NULL CHECK (max_weight IS NULL OR max_weight > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_category_id, code),
  UNIQUE (id, event_category_id),
  CHECK (max_age IS NULL OR max_age >= min_age),
  CHECK (min_weight IS NULL OR max_weight IS NULL OR max_weight > min_weight)
);

CREATE TABLE event_pricing_packages (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id),
  pricing_type SMALLINT NOT NULL CHECK (pricing_type IN (1, 2)),
  category_count SMALLINT NOT NULL CHECK (category_count BETWEEN 1 AND 3),
  price BIGINT NOT NULL CHECK (price >= 0),
  includes_tshirt BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, pricing_type, category_count),
  UNIQUE (id, event_id)
);

CREATE TABLE dojo_registrations (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id),
  dojo_id UUID NOT NULL REFERENCES dojos(id),
  access_code VARCHAR(32) NOT NULL UNIQUE,
  access_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  credential_version INTEGER NOT NULL DEFAULT 1 CHECK (credential_version > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  declarations_accepted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, dojo_id),
  UNIQUE (id, event_id)
);

CREATE TABLE athletes (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id),
  dojo_registration_id UUID NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  birth_date DATE NOT NULL,
  gender SMALLINT NOT NULL CHECK (gender IN (1, 2)),
  weight NUMERIC(5,2) NOT NULL CHECK (weight > 0),
  kta_number VARCHAR(50) NULL,
  tshirt_size VARCHAR(10) NULL,
  pricing_package_id UUID NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, event_id),
  FOREIGN KEY (dojo_registration_id, event_id) REFERENCES dojo_registrations(id, event_id),
  FOREIGN KEY (pricing_package_id, event_id) REFERENCES event_pricing_packages(id, event_id)
);

CREATE TABLE athlete_categories (
  id UUID PRIMARY KEY,
  athlete_id UUID NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  event_category_id UUID NOT NULL REFERENCES event_categories(id),
  event_class_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (athlete_id, event_category_id),
  -- Kelas wajib berada di kategori (disiplin) yang sama.
  FOREIGN KEY (event_class_id, event_category_id) REFERENCES event_classes(id, event_category_id)
);

CREATE TABLE payments (
  id UUID PRIMARY KEY,
  dojo_registration_id UUID NOT NULL REFERENCES dojo_registrations(id),
  file_name VARCHAR(255) NOT NULL,
  file_data BYTEA NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Same-event untuk kategori atlet: event kategori harus sama dengan event atlet.
-- Tidak bisa diekspresikan sebagai FK biasa tanpa kolom event_id tambahan, jadi pakai trigger.
CREATE OR REPLACE FUNCTION check_athlete_category_event()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM athletes a JOIN event_categories c ON c.event_id = a.event_id
    WHERE a.id = NEW.athlete_id AND c.id = NEW.event_category_id
  ) THEN
    RAISE EXCEPTION 'athlete category must belong to the athlete event' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_athlete_categories_same_event
BEFORE INSERT OR UPDATE ON athlete_categories
FOR EACH ROW EXECUTE FUNCTION check_athlete_category_event();

-- Index semua foreign key.
CREATE INDEX idx_event_categories_event ON event_categories(event_id);
CREATE INDEX idx_event_classes_category ON event_classes(event_category_id);
CREATE INDEX idx_pricing_packages_event ON event_pricing_packages(event_id);
CREATE INDEX idx_dojo_registrations_event ON dojo_registrations(event_id);
CREATE INDEX idx_dojo_registrations_dojo ON dojo_registrations(dojo_id);
CREATE INDEX idx_athletes_event ON athletes(event_id);
CREATE INDEX idx_athletes_registration ON athletes(dojo_registration_id);
CREATE INDEX idx_athletes_package ON athletes(pricing_package_id);
CREATE INDEX idx_athlete_categories_athlete ON athlete_categories(athlete_id);
CREATE INDEX idx_athlete_categories_category ON athlete_categories(event_category_id);
CREATE INDEX idx_athlete_categories_class ON athlete_categories(event_class_id);
CREATE INDEX idx_payments_registration ON payments(dojo_registration_id);

CREATE TRIGGER trg_admin_users_updated_at BEFORE UPDATE ON admin_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_dojos_updated_at BEFORE UPDATE ON dojos FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_event_categories_updated_at BEFORE UPDATE ON event_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_event_classes_updated_at BEFORE UPDATE ON event_classes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_event_pricing_packages_updated_at BEFORE UPDATE ON event_pricing_packages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_dojo_registrations_updated_at BEFORE UPDATE ON dojo_registrations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_athletes_updated_at BEFORE UPDATE ON athletes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_athlete_categories_updated_at BEFORE UPDATE ON athlete_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
