import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertCircle,
  Brain,
  Clock,
  FileAudio,
  Loader2,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { StatCard } from "@/components/StatCard";
import { useAuth } from "@/hooks/useAuth";
import {
  useAdminAllAnalyses,
  useAdminUsers,
  useIsAdmin,
  useToggleUserAdmin,
  useTrainingSampleCounts,
} from "@/lib/data";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin Console — VeriVox" },
      {
        name: "description",
        content: "Manage platform users, admin privileges, and global detection activity.",
      },
    ],
  }),
  component: AdminPage,
});

const verdictBadge = {
  deepfake: "bg-destructive/15 text-destructive",
  suspicious: "bg-warning/15 text-warning",
  authentic: "bg-success/15 text-success",
} as const;

function AdminPage() {
  const { user } = useAuth();
  const { data: isAdmin = false, isLoading: adminLoading } = useIsAdmin(user?.id);
  const { data: users = [], isLoading: usersLoading } = useAdminUsers(isAdmin);
  const { data: allAnalyses = [] } = useAdminAllAnalyses(isAdmin);
  const { data: sampleCounts } = useTrainingSampleCounts();
  const toggleAdmin = useToggleUserAdmin();

  if (adminLoading) {
    return (
      <AppShell title="Admin Console" subtitle="Checking access permissions…">
        <div className="panel flex h-40 items-center justify-center text-xs text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Verifying admin access…
        </div>
      </AppShell>
    );
  }

  if (!isAdmin) {
    return (
      <AppShell
        title="Admin Console"
        subtitle="Restricted area — administrator access required."
      >
        <section className="panel mx-auto max-w-md space-y-4 p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
          <h2 className="text-base font-semibold">Admin access required</h2>
          <p className="text-xs text-muted-foreground">
            This console is reserved for VeriVox administrators.
          </p>
          <Link
            to="/dashboard"
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            Back to Detection Console
          </Link>
        </section>
      </AppShell>
    );
  }

  const adminCount = users.filter((u) => u.is_admin).length;
  const flaggedCount = allAnalyses.filter((a) => a.verdict !== "authentic").length;

  async function handleToggleAdmin(targetId: string, nextVal: boolean, label: string) {
    try {
      await toggleAdmin.mutateAsync({ userId: targetId, isAdmin: nextVal });
      toast.success(
        nextVal ? `Promoted ${label} to Admin.` : `Removed Admin access from ${label}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update user role.");
    }
  }

  return (
    <AppShell
      title="Admin Console"
      subtitle="Full platform oversight — manage users, roles, training datasets, and scans."
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Registered users" value={String(users.length)} icon={Users} />
        <StatCard
          label="Administrators"
          value={String(adminCount)}
          icon={ShieldCheck}
          tone="success"
        />
        <StatCard
          label="Platform scans"
          value={String(allAnalyses.length)}
          icon={FileAudio}
          hint={`${flaggedCount} flagged`}
        />
        <StatCard
          label="Training samples"
          value={(sampleCounts?.total ?? 0).toLocaleString()}
          icon={Brain}
          tone="warning"
          hint={`${(sampleCounts?.real ?? 0).toLocaleString()} real · ${(sampleCounts?.fake ?? 0).toLocaleString()} fake`}
        />
      </div>

      <section className="panel mt-5 flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <p className="label-xs">Admin shortcut</p>
          <h2 className="text-sm font-semibold">Manage real vs. fake training dataset</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload labelled real and deepfake audio to Supabase and trigger model retraining.
          </p>
        </div>
        <Link
          to="/training"
          className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          <Brain className="h-4 w-4" /> Open Model Training
        </Link>
      </section>

      <section className="panel mt-5 overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <p className="label-xs">Access control</p>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Shield className="h-4 w-4 text-primary" /> Registered users & permissions
            </h2>
          </div>
          {usersLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface-2/60 text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Organization / Role</th>
                <th className="px-5 py-3">Provider</th>
                <th className="px-5 py-3">Last Sign-in</th>
                <th className="px-5 py-3">Access</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => {
                const isSelf = user?.id === u.id;
                const label = u.full_name || u.email || u.id.slice(0, 8);
                return (
                  <tr key={u.id} className="hover:bg-surface-2/40">
                    <td className="px-5 py-3">
                      <p className="font-medium text-foreground">{u.full_name || "—"}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {u.email || u.id.slice(0, 12)}
                      </p>
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">
                      {[u.organization, u.role].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="px-5 py-3 uppercase text-muted-foreground">
                      {u.auth_provider || "email"}
                    </td>
                    <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">
                      {u.last_sign_in_at
                        ? new Date(u.last_sign_in_at).toLocaleString()
                        : new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          u.is_admin
                            ? "bg-primary/15 text-primary"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {u.is_admin ? "Admin" : "User"}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {isSelf ? (
                        <span className="text-[11px] text-muted-foreground">You</span>
                      ) : (
                        <button
                          type="button"
                          disabled={toggleAdmin.isPending}
                          onClick={() => handleToggleAdmin(u.id, !u.is_admin, label)}
                          className="rounded-md border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-secondary disabled:opacity-50"
                        >
                          {u.is_admin ? "Remove Admin" : "Make Admin"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && !usersLoading && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-muted-foreground">
                    No user profiles found yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel mt-5 overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <p className="label-xs">Security & session log</p>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-primary" /> Account IDs, credential status & login timings
          </h2>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Passwords are hashed with bcrypt inside Supabase Auth and cannot be viewed in
            plaintext for user security.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface-2/60 text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-5 py-3">User ID</th>
                <th className="px-5 py-3">Login Email</th>
                <th className="px-5 py-3">Password / Auth</th>
                <th className="px-5 py-3">Registered At</th>
                <th className="px-5 py-3">Last Login Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={`log-${u.id}`} className="hover:bg-surface-2/40">
                  <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">{u.id}</td>
                  <td className="px-5 py-3 font-medium">{u.email || "—"}</td>
                  <td className="px-5 py-3">
                    <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-medium text-success">
                      <Lock className="h-3 w-3" />
                      {u.auth_provider === "google" ? "OAuth (Google)" : "Encrypted (bcrypt)"}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">
                    {new Date(u.created_at).toLocaleString()}
                  </td>
                  <td className="px-5 py-3 font-mono text-[11px] text-foreground">
                    {u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString() : "Never"}
                  </td>
                </tr>
              ))}
              {users.length === 0 && !usersLoading && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-muted-foreground">
                    No login records found yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel mt-5 overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <p className="label-xs">Global audit log</p>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <ShieldAlert className="h-4 w-4 text-primary" /> Recent analyses across all users
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface-2/60 text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-5 py-3">File</th>
                <th className="px-5 py-3">Verdict</th>
                <th className="px-5 py-3">Confidence</th>
                <th className="px-5 py-3">Model</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {allAnalyses.slice(0, 25).map((a) => (
                <tr key={a.recordId ?? a.id} className="hover:bg-surface-2/40">
                  <td className="px-5 py-3 font-medium">{a.fileName}</td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${verdictBadge[a.verdict]}`}
                    >
                      {a.verdict}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono">{a.confidence}%</td>
                  <td className="px-5 py-3 text-muted-foreground">{a.model}</td>
                  <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">
                    {new Date(a.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {allAnalyses.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-muted-foreground">
                    No analyses recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  );
}
