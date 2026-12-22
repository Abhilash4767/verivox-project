-- Admin role & strict RLS policies for VeriVox.
-- Only admins can manage real/fake training samples, launch training runs,
-- view all registered users, and inspect platform-wide analyses.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;

-- SECURITY DEFINER helper so RLS policies can check admin status without recursion
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND is_admin = true
  );
$$;

-- Prevent non-admin users from escalating their own is_admin flag
CREATE OR REPLACE FUNCTION public.prevent_admin_self_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin AND NOT public.is_admin() THEN
    -- Allow service_role / SQL editor (auth.uid() IS NULL) to promote the first admin
    IF auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Only admins can change admin privileges.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_prevent_admin_escalation ON public.profiles;
CREATE TRIGGER profiles_prevent_admin_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_self_escalation();

-- profiles: users manage their own row; admins can view & manage all profiles
DROP POLICY IF EXISTS "profiles_own" ON public.profiles;
CREATE POLICY "profiles_read_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id OR public.is_admin());
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());
CREATE POLICY "profiles_delete_admin" ON public.profiles
  FOR DELETE TO authenticated USING (public.is_admin());

-- analyses: users manage their own; admins can view & delete any
DROP POLICY IF EXISTS "analyses_own" ON public.analyses;
CREATE POLICY "analyses_select_own_or_admin" ON public.analyses
  FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "analyses_insert_own" ON public.analyses
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "analyses_update_own_or_admin" ON public.analyses
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "analyses_delete_own_or_admin" ON public.analyses
  FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.is_admin());

-- training_samples: ADMIN ONLY
DROP POLICY IF EXISTS "training_samples_own" ON public.training_samples;
CREATE POLICY "training_samples_admin_only" ON public.training_samples
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- training_runs: ADMIN ONLY
DROP POLICY IF EXISTS "training_runs_own" ON public.training_runs;
CREATE POLICY "training_runs_admin_only" ON public.training_runs
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- training-audio storage bucket: ADMIN ONLY
DROP POLICY IF EXISTS "training_audio_own_read" ON storage.objects;
DROP POLICY IF EXISTS "training_audio_own_write" ON storage.objects;
DROP POLICY IF EXISTS "training_audio_own_update" ON storage.objects;
DROP POLICY IF EXISTS "training_audio_own_delete" ON storage.objects;

CREATE POLICY "training_audio_admin_read" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'training-audio' AND public.is_admin());
CREATE POLICY "training_audio_admin_write" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'training-audio' AND public.is_admin());
CREATE POLICY "training_audio_admin_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'training-audio' AND public.is_admin())
  WITH CHECK (bucket_id = 'training-audio' AND public.is_admin());
CREATE POLICY "training_audio_admin_delete" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'training-audio' AND public.is_admin());

-- After running this migration, promote YOUR account to admin:
-- UPDATE public.profiles SET is_admin = true WHERE email = 'your-email@gmail.com';
