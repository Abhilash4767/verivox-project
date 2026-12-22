-- Upgrade public.profiles to store phone/profile metadata and login timestamps.
-- NOTE: Passwords are NEVER stored here. Supabase Auth (auth.users) securely
-- hashes (bcrypt) and stores email/password credentials in the backend database.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS organization TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS auth_provider TEXT,
  ADD COLUMN IF NOT EXISTS last_sign_in_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS profiles_phone_idx ON public.profiles (phone);

-- Automatically create/sync a profile row whenever a user signs up in auth.users
CREATE OR REPLACE FUNCTION public.handle_auth_user_upsert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, phone, organization, role, auth_provider, last_sign_in_at)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data ->> 'full_name',
    COALESCE(NEW.phone, NEW.raw_user_meta_data ->> 'phone'),
    NEW.raw_user_meta_data ->> 'organization',
    NEW.raw_user_meta_data ->> 'role',
    NEW.raw_app_meta_data ->> 'provider',
    NEW.last_sign_in_at
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    organization = COALESCE(EXCLUDED.organization, public.profiles.organization),
    role = COALESCE(EXCLUDED.role, public.profiles.role),
    auth_provider = COALESCE(EXCLUDED.auth_provider, public.profiles.auth_provider),
    last_sign_in_at = COALESCE(EXCLUDED.last_sign_in_at, now()),
    updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_or_updated ON auth.users;
CREATE TRIGGER on_auth_user_created_or_updated
  AFTER INSERT OR UPDATE ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_upsert();
