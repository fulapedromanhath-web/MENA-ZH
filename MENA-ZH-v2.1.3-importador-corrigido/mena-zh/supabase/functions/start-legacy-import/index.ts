import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return new Response("Não autenticado", { status: 401, headers: cors });
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const workerUrl = Deno.env.get("MENA_IMPORT_WORKER_URL")!;
    const workerSecret = Deno.env.get("MENA_WORKER_SHARED_SECRET")!;
    if (!workerUrl || !workerSecret) throw new Error("Configuração do processador online incompleta.");

    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return new Response("Sessão inválida", { status: 401, headers: cors });

    const admin = createClient(url, service);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("company_id,role,active").eq("user_id", user.id).single();
    if (profileError || !profile?.active || profile.role !== "admin")
      return new Response("Apenas administradores activos podem importar backups.", { status: 403, headers: cors });

    const body = await req.json();
    const { storeCode, fileName, storagePath } = body;
    if (!["LG", "LP"].includes(storeCode) || typeof fileName !== "string" ||
        typeof storagePath !== "string" || !storagePath.startsWith(`${profile.company_id}/`))
      return new Response("Dados de importação inválidos.", { status: 400, headers: cors });

    const { data: store, error: storeError } = await admin.from("stores")
      .select("id,company_id,code").eq("company_id", profile.company_id).eq("code", storeCode).single();
    if (storeError || !store) return new Response("Loja não encontrada.", { status: 404, headers: cors });

    const { data: signed, error: signedError } = await admin.storage.from("mena-private-backups")
      .createSignedUrl(storagePath, 60 * 60);
    if (signedError || !signed?.signedUrl) throw new Error("Não foi possível criar URL temporário do backup.");

    const { data: job, error: jobError } = await admin.from("legacy_import_jobs").insert({
      company_id: profile.company_id, store_id: store.id, store_code: storeCode,
      source_file_name: fileName, storage_path: storagePath, status: "queued", created_by: user.id,
    }).select("id").single();
    if (jobError || !job) throw new Error(jobError?.message || "Não foi possível registar o trabalho.");

    const response = await fetch(`${workerUrl.replace(/\/$/, "")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mena-worker-key": workerSecret },
      body: JSON.stringify({ job_id: job.id, store_code: storeCode, signed_url: signed.signedUrl,
        file_name: fileName, supabase_url: url }),
    });
    if (!response.ok) {
      const message = await response.text();
      await admin.from("legacy_import_jobs").update({ status: "failed", error_summary: message.slice(0, 1500) }).eq("id", job.id);
      throw new Error(`O processador online recusou o trabalho: ${message}`);
    }
    return new Response(JSON.stringify({ accepted: true, jobId: job.id }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Erro interno" }),
      { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
