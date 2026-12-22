import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Analysis } from "@/lib/analysis";

export interface TrainingSample {
  id: string;
  file_name: string;
  label: "real" | "fake";
  storage_path: string;
  size_kb: number;
  duration_sec: number | null;
  notes: string | null;
  created_at: string;
}

export interface TrainingRun {
  id: string;
  name: string;
  status: string;
  epochs: number;
  dataset_size: number;
  accuracy: number | null;
  val_accuracy: number | null;
  loss: number | null;
  external_job_id: string | null;
  message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface ModelSettings {
  inference_url: string | null;
  training_url: string | null;
  model_name: string;
  threshold_fake: number;
  threshold_review: number;
  retention_days: number;
}

export function rowToAnalysis(row: Record<string, unknown>): Analysis {
  const payload = (row["payload"] ?? {}) as Partial<Analysis>;
  return {
    ...(payload as Analysis),
    recordId: row["id"] as string,
    id: (row["analysis_ref"] as string) ?? payload.id ?? "",
    fileName: (row["file_name"] as string) ?? payload.fileName ?? "",
    createdAt: (row["created_at"] as string) ?? payload.createdAt ?? new Date().toISOString(),
    verdict: (row["verdict"] as Analysis["verdict"]) ?? payload.verdict ?? "authentic",
    confidence: Number(row["confidence"] ?? payload.confidence ?? 0),
    audioPath: (row["audio_path"] as string | null) ?? null,
  };
}

/* ---------------- analyses ---------------- */

export function useAnalyses() {
  return useQuery({
    queryKey: ["analyses"],
    queryFn: async (): Promise<Analysis[]> => {
      const { data, error } = await supabase
        .from("analyses")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((r) => rowToAnalysis(r as Record<string, unknown>));
    },
  });
}

export function useDeleteAllAnalyses() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not signed in");
      const { error } = await supabase.from("analyses").delete().eq("user_id", auth.user.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["analyses"] }),
  });
}

/* ---------------- settings ---------------- */

const DEFAULT_SETTINGS: ModelSettings = {
  inference_url: "http://127.0.0.1:8000/predict",
  training_url: "http://127.0.0.1:8000/train",
  model_name: "SpectroCNN (PyTorch)",
  threshold_fake: 0.50,
  threshold_review: 0.35,
  retention_days: 90,
};

export function useModelSettings() {
  return useQuery({
    queryKey: ["model_settings"],
    queryFn: async (): Promise<ModelSettings> => {
      const { data, error } = await supabase.from("model_settings").select("*").maybeSingle();
      if (error) throw error;
      return data ? ({ ...DEFAULT_SETTINGS, ...data } as ModelSettings) : DEFAULT_SETTINGS;
    },
  });
}

export function useSaveModelSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<ModelSettings>) => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not signed in");
      const { error } = await supabase
        .from("model_settings")
        .upsert({ user_id: auth.user.id, ...patch }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["model_settings"] }),
  });
}

/* ---------------- training ---------------- */

export function useTrainingSampleCounts() {
  const qc = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel("training_samples_counts_realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "training_samples" },
        () => {
          void qc.invalidateQueries({ queryKey: ["training_samples_counts"] });
          void qc.invalidateQueries({ queryKey: ["training_samples"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [qc]);

  return useQuery({
    queryKey: ["training_samples_counts"],
    queryFn: async (): Promise<{ real: number; fake: number; total: number }> => {
      const [realRes, fakeRes] = await Promise.all([
        supabase
          .from("training_samples")
          .select("id", { count: "exact", head: true })
          .eq("label", "real"),
        supabase
          .from("training_samples")
          .select("id", { count: "exact", head: true })
          .eq("label", "fake"),
      ]);
      if (realRes.error) throw realRes.error;
      if (fakeRes.error) throw fakeRes.error;
      const real = realRes.count ?? 0;
      const fake = fakeRes.count ?? 0;
      return { real, fake, total: real + fake };
    },
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

export function useTrainingSamples() {
  return useQuery({
    queryKey: ["training_samples"],
    queryFn: async (): Promise<TrainingSample[]> => {
      const { data, error } = await supabase
        .from("training_samples")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as TrainingSample[];
    },
  });
}

export function useTrainingRuns() {
  return useQuery({
    queryKey: ["training_runs"],
    queryFn: async (): Promise<TrainingRun[]> => {
      const { data, error } = await supabase
        .from("training_runs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as TrainingRun[];
    },
  });
}

export async function uploadToBucket(bucket: string, file: File) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Not signed in");
  const safe = file.name.replace(/[^\w.-]+/g, "_");
  const path = `${auth.user.id}/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}

export function useAddTrainingSample() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, label }: { file: File; label: "real" | "fake" }) => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not signed in");
      const path = await uploadToBucket("training-audio", file);
      const { error } = await supabase.from("training_samples").insert({
        user_id: auth.user.id,
        file_name: file.name,
        label,
        storage_path: path,
        size_kb: Math.max(1, Math.round(file.size / 1024)),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["training_samples"] });
      qc.invalidateQueries({ queryKey: ["training_samples_counts"] });
    },
  });
}

export function useDeleteTrainingSample() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sample: TrainingSample) => {
      await supabase.storage.from("training-audio").remove([sample.storage_path]);
      const { error } = await supabase.from("training_samples").delete().eq("id", sample.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["training_samples"] });
      qc.invalidateQueries({ queryKey: ["training_samples_counts"] });
    },
  });
}

/* ---------------- admin / RBAC ---------------- */

export interface AdminProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  organization: string | null;
  role: string | null;
  auth_provider: string | null;
  is_admin: boolean;
  last_sign_in_at: string | null;
  created_at: string;
}

export function useIsAdmin(userId?: string | null) {
  return useQuery({
    queryKey: ["is_admin", userId ?? "anon"],
    queryFn: async (): Promise<boolean> => {
      const uid = userId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return false;
      const { data, error } = await supabase
        .from("profiles")
        .select("is_admin")
        .eq("id", uid)
        .maybeSingle();
      if (error || !data) return false;
      return Boolean((data as { is_admin?: boolean }).is_admin);
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

export function useAdminUsers(enabled: boolean) {
  return useQuery({
    queryKey: ["admin_users"],
    enabled,
    queryFn: async (): Promise<AdminProfile[]> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as AdminProfile[];
    },
  });
}

export function useAdminAllAnalyses(enabled: boolean) {
  return useQuery({
    queryKey: ["admin_analyses"],
    enabled,
    queryFn: async (): Promise<(Analysis & { userId?: string })[]> => {
      const { data, error } = await supabase
        .from("analyses")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((r) => {
        const rec = r as Record<string, unknown>;
        return {
          ...rowToAnalysis(rec),
          userId: rec["user_id"] as string,
        };
      });
    },
  });
}

export function useToggleUserAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, isAdmin }: { userId: string; isAdmin: boolean }) => {
      const { error } = await supabase
        .from("profiles")
        .update({ is_admin: isAdmin })
        .eq("id", userId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin_users"] }),
  });
}
