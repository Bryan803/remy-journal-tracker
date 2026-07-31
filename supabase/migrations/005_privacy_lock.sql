CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE habits ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE journal_entries ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE privacy_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  pin_hash TEXT,
  unlock_duration_minutes INTEGER NOT NULL DEFAULT 15 CHECK (unlock_duration_minutes BETWEEN 1 AND 480),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE privacy_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their privacy preferences" ON privacy_settings FOR SELECT USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION set_privacy_pin(p_pin TEXT, p_duration INTEGER DEFAULT 15)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR p_pin !~ '^\d{6}$' OR p_duration NOT BETWEEN 1 AND 480 THEN RAISE EXCEPTION 'Invalid privacy settings'; END IF;
  INSERT INTO privacy_settings (user_id, pin_hash, unlock_duration_minutes, failed_attempts, locked_until, updated_at)
  VALUES (auth.uid(), crypt(p_pin, gen_salt('bf')), p_duration, 0, NULL, NOW())
  ON CONFLICT (user_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, unlock_duration_minutes = EXCLUDED.unlock_duration_minutes, failed_attempts = 0, locked_until = NULL, updated_at = NOW();
END; $$;

CREATE OR REPLACE FUNCTION verify_privacy_pin(p_pin TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE settings privacy_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR p_pin !~ '^\d{6}$' THEN RETURN FALSE; END IF;
  SELECT * INTO settings FROM privacy_settings WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR settings.pin_hash IS NULL OR (settings.locked_until IS NOT NULL AND settings.locked_until > NOW()) THEN RETURN FALSE; END IF;
  IF crypt(p_pin, settings.pin_hash) = settings.pin_hash THEN
    UPDATE privacy_settings SET failed_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE user_id = auth.uid(); RETURN TRUE;
  END IF;
  UPDATE privacy_settings SET failed_attempts = failed_attempts + 1, locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END, updated_at = NOW() WHERE user_id = auth.uid();
  RETURN FALSE;
END; $$;

CREATE OR REPLACE FUNCTION remove_privacy_pin(p_pin TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT verify_privacy_pin(p_pin) THEN RETURN FALSE; END IF;
  UPDATE privacy_settings SET pin_hash = NULL, failed_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE user_id = auth.uid(); RETURN TRUE;
END; $$;

CREATE TRIGGER update_privacy_settings_updated_at BEFORE UPDATE ON privacy_settings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
