import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  AudioWaveform,
  Building2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "VeriVox — Deepfake Audio Detection Console" },
      {
        name: "description",
        content:
          "Sign in to VeriVox, the agentic AI console for deepfake audio detection with explainable forensic evidence.",
      },
      { property: "og:title", content: "VeriVox — Deepfake Audio Detection Console" },
      {
        property: "og:description",
        content: "Agentic AI deepfake audio detection with explainable forensic evidence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LoginPage,
});

type AuthMode = "signin" | "signup" | "forgot" | "reset";

async function upsertProfile(
  user: SupabaseUser,
  extra?: {
    fullName?: string;
    organization?: string;
    role?: string;
    provider?: string;
  },
) {
  const meta = user.user_metadata ?? {};
  const fullName = extra?.fullName?.trim() || (meta["full_name"] as string) || null;
  const organization = extra?.organization?.trim() || (meta["organization"] as string) || null;
  const role = extra?.role?.trim() || (meta["role"] as string) || null;
  const authProvider =
    extra?.provider || (user.app_metadata?.["provider"] as string | undefined) || null;

  const { error } = await supabase.from("profiles").upsert({
    id: user.id,
    email: user.email ?? null,
    full_name: fullName,
    organization,
    role,
    auth_provider: authProvider,
    last_sign_in_at: new Date().toISOString(),
  });

  // Graceful fallback if the extended profile columns migration hasn't been applied yet
  if (error) {
    await supabase.from("profiles").upsert({
      id: user.id,
      email: user.email ?? null,
      full_name: fullName,
    });
  }
}

function LoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const oauthErr = params.get("error_description") || params.get("error");
    if (oauthErr) setError(decodeURIComponent(oauthErr.replace(/\+/g, " ")));

    const isRecovery =
      params.get("mode") === "reset" ||
      params.get("type") === "recovery" ||
      hashParams.get("type") === "recovery";
    if (isRecovery) {
      setMode("reset");
      setNotice("Enter your new password below to finish resetting your account.");
    } else {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) navigate({ to: "/dashboard", replace: true });
      });
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("reset");
        setError("");
        setNotice("Enter your new password below to finish resetting your account.");
        return;
      }
      if (session && !isRecovery) {
        if (event === "SIGNED_IN") {
          void upsertProfile(session.user);
        }
        navigate({ to: "/dashboard", replace: true });
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    try {
      if (mode === "signup") {
        if (!fullName.trim()) {
          setBusy(false);
          return setError("Enter your full name.");
        }
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            data: {
              full_name: fullName.trim(),
              organization: organization.trim() || undefined,
              role: role.trim() || undefined,
            },
          },
        });
        if (err) throw err;
        if (data.user && data.session) {
          await upsertProfile(data.user, {
            fullName,
            organization,
            role,
            provider: "email",
          });
          navigate({ to: "/dashboard", replace: true });
        } else {
          setNotice("Check your inbox to confirm your email, then sign in.");
          setMode("signin");
        }
      } else {
        const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        if (data.user) {
          await upsertProfile(data.user, {
            fullName,
            organization,
            role,
            provider: "email",
          });
        }
        navigate({ to: "/dashboard", replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForgot(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Enter a valid email address.");
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/?mode=reset`,
      });
      if (err) throw err;
      setNotice("Password reset link sent! Check your email inbox (and spam folder).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset email.");
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (password.length < 8) return setError("New password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const { data, error: err } = await supabase.auth.updateUser({ password });
      if (err) throw err;
      if (data.user) await upsertProfile(data.user);
      setNotice("Password updated successfully! Redirecting to dashboard...");
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError("");
    setNotice("");
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (err) {
      setBusy(false);
      setError(err.message || "Google sign-in failed. Try again.");
    }
  }

  const handleSubmit =
    mode === "forgot" ? submitForgot : mode === "reset" ? submitReset : submitEmail;

  const heading =
    mode === "signup"
      ? "Create your analyst account"
      : mode === "forgot"
        ? "Reset your password"
        : mode === "reset"
          ? "Set a new password"
          : "Sign in to the console";

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="grid-bg relative hidden flex-col justify-between border-r border-border bg-surface/40 p-12 lg:flex">
        <div className="flex items-center gap-2">
          <AudioWaveform className="h-5 w-5 text-primary" />
          <span className="font-semibold">VeriVox</span>
          <span className="label-xs ml-2">Agentic XAI Platform</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            Agentic AI for Deepfake Audio Detection with Explainable AI (XAI)
          </h2>
          <p className="mt-4 text-sm text-muted-foreground">
            Seven specialised agents — Upload, Preprocessing, Feature Extraction, CNN, Wav2Vec2,
            Reasoning and XAI — collaborate on every sample and return SHAP, LIME and saliency
            evidence alongside the verdict.
          </p>
          <div className="mt-8 flex items-center gap-6 font-mono text-xs text-muted-foreground">
            <span>99.2% AUC</span>
            <span>· 7 agents</span>
            <span>· SOC 2 aligned</span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-success" /> Passwords are encrypted and stored
          securely by Supabase Auth
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={handleSubmit} className="panel w-full max-w-sm space-y-4 p-8">
          <div>
            <p className="label-xs">Secure access</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">{heading}</h1>
          </div>

          {(mode === "signin" || mode === "signup") && (
            <>
              <button
                type="button"
                onClick={google}
                disabled={busy}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-input bg-background text-sm font-medium transition-colors hover:bg-secondary disabled:opacity-60"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1a5.9 5.9 0 1 1 0-11.8c1.7 0 2.85.72 3.5 1.35l2.4-2.3A9.2 9.2 0 0 0 12 2.9a9.1 9.1 0 1 0 0 18.2c5.26 0 8.73-3.7 8.73-8.9 0-.6-.06-1.05-.13-1.5z"
                  />
                </svg>
                Continue with Google
              </button>

              <div className="flex items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> or email{" "}
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          {mode === "signup" && (
            <>
              <div className="space-y-1.5">
                <label className="label-xs" htmlFor="name">
                  Full name
                </label>
                <div className="flex items-center gap-2 rounded-md border border-input bg-background px-3">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <input
                    id="name"
                    value={fullName}
                    maxLength={80}
                    onChange={(e) => setFullName(e.target.value)}
                    className="h-10 w-full bg-transparent text-sm outline-none"
                    placeholder="Alex Morgan"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label className="label-xs" htmlFor="org">
                    Organization
                  </label>
                  <div className="flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <input
                      id="org"
                      value={organization}
                      maxLength={80}
                      onChange={(e) => setOrganization(e.target.value)}
                      className="h-9 w-full bg-transparent text-xs outline-none"
                      placeholder="Optional"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="label-xs" htmlFor="role">
                    Role
                  </label>
                  <input
                    id="role"
                    value={role}
                    maxLength={60}
                    onChange={(e) => setRole(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none"
                    placeholder="Analyst (opt.)"
                  />
                </div>
              </div>
            </>
          )}

          {(mode === "signin" || mode === "signup" || mode === "forgot") && (
            <div className="space-y-1.5">
              <label className="label-xs" htmlFor="email">
                Email address
              </label>
              <div className="flex items-center gap-2 rounded-md border border-input bg-background px-3">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  maxLength={120}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-10 w-full bg-transparent text-sm outline-none"
                  placeholder="you@company.com"
                  required
                />
              </div>
            </div>
          )}

          {(mode === "signin" || mode === "signup" || mode === "reset") && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="label-xs" htmlFor="password">
                  {mode === "reset" ? "New password" : "Password"}
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 rounded-md border border-input bg-background px-3">
                <Lock className="h-4 w-4 text-muted-foreground" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  maxLength={64}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full bg-transparent text-sm outline-none"
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>
          )}

          {mode === "reset" && (
            <div className="space-y-1.5">
              <label className="label-xs" htmlFor="confirmPassword">
                Confirm new password
              </label>
              <div className="flex items-center gap-2 rounded-md border border-input bg-background px-3">
                <Lock className="h-4 w-4 text-muted-foreground" />
                <input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  maxLength={64}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-10 w-full bg-transparent text-sm outline-none"
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}
          {notice && <p className="text-xs text-success">{notice}</p>}

          <button
            type="submit"
            disabled={busy}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signin"
              ? "Sign in"
              : mode === "signup"
                ? "Create account"
                : mode === "forgot"
                  ? "Send reset link"
                  : "Update password"}
          </button>

          {(mode === "forgot" || mode === "reset") && (
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="flex w-full items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
            </button>
          )}

          {(mode === "signin" || mode === "signup") && (
            <p className="text-center text-xs text-muted-foreground">
              {mode === "signin" ? "New to VeriVox?" : "Already have an account?"}{" "}
              <button
                type="button"
                onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
                className="text-primary hover:underline"
              >
                {mode === "signin" ? "Create an account" : "Sign in"}
              </button>
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
