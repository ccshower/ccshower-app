"use server";

import { revalidatePath } from "next/cache";

import { verificarOsFluxoLiberado } from "@/app/ordens-servico/bloqueio-operacional-actions";
import {
  OS_AMBIENTES_MAX,
  parseAmbienteValorInput,
  patchTotaisAoMudarSomaAmbientes,
  somaParciaisAmbientes,
  type OsAmbienteFormRow,
} from "@/lib/ordens-servico/os-ambientes";
import { parseOsStage } from "@/lib/ordens-servico/operacional-snapshot";
import { OS_ANEXO_TIPO_VISITA } from "@/lib/ordens-servico/visita-comercial";
import { createClient } from "@/lib/supabase/server";
import type { OsAmbiente } from "@/lib/types/database";

export type ActionResult =
  | { ok: true; id?: string; ambientes?: OsAmbiente[] }
  | { ok: false; message: string };

async function requireAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Session expired");
  return { supabase, userId: user.id };
}

function revalidateOs(osId: string) {
  revalidatePath("/ordens-servico");
  revalidatePath("/admin/centro-operacional");
  revalidatePath("/operacao");
  revalidatePath("/os", "layout");
  revalidatePath(`/os/${osId}`);
}

export async function listarAmbientesOs(
  osId: string,
): Promise<{ ambientes: OsAmbiente[]; error?: string }> {
  try {
    const { supabase } = await requireAuth();
    const { data, error } = await supabase
      .from("os_ambientes")
      .select("*")
      .eq("ordem_servico_id", osId)
      .order("sort_order", { ascending: true })
      .order("criado_em", { ascending: true });

    if (error) return { ambientes: [], error: error.message };
    return { ambientes: (data ?? []) as OsAmbiente[] };
  } catch (e) {
    return {
      ambientes: [],
      error: e instanceof Error ? e.message : "Error loading environments",
    };
  }
}

export async function salvarAmbientesComercial(
  osId: string,
  rows: OsAmbienteFormRow[],
): Promise<ActionResult> {
  try {
    const { supabase } = await requireAuth();
    const bloqueio = await verificarOsFluxoLiberado(supabase, osId);
    if (bloqueio) return bloqueio;

    const { data: os, error: osErr } = await supabase
      .from("ordens_servico")
      .select("id, empresa_id, etapa_atual, valor_comercial, valor_projeto, valor_final")
      .eq("id", osId)
      .single();

    if (osErr || !os) {
      return { ok: false, message: osErr?.message ?? "Work order not found" };
    }

    if (parseOsStage(os.etapa_atual as string) !== "commercial") {
      return { ok: false, message: "Work order is not in the commercial stage" };
    }

    if (rows.length > OS_AMBIENTES_MAX) {
      return {
        ok: false,
        message: `Maximum ${OS_AMBIENTES_MAX} environments per work order`,
      };
    }

    const trimmed = rows
      .map((row, index) => ({
        id: row.id.trim(),
        nome: row.nome.trim(),
        especificacoes: row.especificacoes.trim(),
        valor_comercial: parseAmbienteValorInput(row.valor_comercial),
        sort_order: index,
        ativo: row.ativo !== false,
      }))
      .filter((row) => row.nome.length > 0);

    for (const row of trimmed) {
      if (!row.id) {
        return { ok: false, message: "Invalid environment id" };
      }
    }

    const keepIds = trimmed.map((r) => r.id);

    const { data: existing } = await supabase
      .from("os_ambientes")
      .select("id, valor_comercial, ativo")
      .eq("ordem_servico_id", osId);

    const somaAntes = somaParciaisAmbientes(existing ?? []);

    const toDeactivate = (existing ?? [])
      .filter((r) => r.ativo !== false)
      .map((r) => r.id as string)
      .filter((id) => !keepIds.includes(id));

    if (toDeactivate.length > 0) {
      const { error: deactErr } = await supabase
        .from("os_ambientes")
        .update({ ativo: false })
        .in("id", toDeactivate);
      if (deactErr) return { ok: false, message: deactErr.message };
    }

    const empresaId = os.empresa_id as string | null;

    for (const row of trimmed) {
      const payload = {
        ordem_servico_id: osId,
        empresa_id: empresaId,
        nome: row.nome,
        especificacoes: row.especificacoes || null,
        valor_comercial: row.valor_comercial,
        sort_order: row.sort_order,
        ativo: row.ativo,
      };

      const { data: found } = await supabase
        .from("os_ambientes")
        .select("id")
        .eq("id", row.id)
        .maybeSingle();

      if (found?.id) {
        const { data: updated, error: updErr } = await supabase
          .from("os_ambientes")
          .update(payload)
          .eq("id", row.id)
          .select("id");
        if (updErr) return { ok: false, message: updErr.message };
        if (!updated?.length) {
          return {
            ok: false,
            message: "Could not save the environment. Check permissions.",
          };
        }
      } else {
        const { error: insErr } = await supabase.from("os_ambientes").insert({
          id: row.id,
          ...payload,
        });
        if (insErr) return { ok: false, message: insErr.message };
      }
    }

    const somaDepois = somaParciaisAmbientes(trimmed);
    const totais = await aplicarPatchTotaisAmbientes(supabase, osId, os, somaAntes, somaDepois);
    if (totais) return totais;

    const { ambientes } = await listarAmbientesOs(osId);
    revalidateOs(osId);
    return { ok: true, id: osId, ambientes };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Error saving environments",
    };
  }
}

async function aplicarPatchTotaisAmbientes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  osId: string,
  os: {
    etapa_atual: string;
    valor_comercial: number | string | null;
    valor_projeto: number | string | null;
    valor_final: number | string | null;
  },
  somaAntes: number,
  somaDepois: number,
): Promise<ActionResult | null> {
  const patch = patchTotaisAoMudarSomaAmbientes(os, somaAntes, somaDepois);
  if (Object.keys(patch).length === 0) return null;

  const { error } = await supabase.from("ordens_servico").update(patch).eq("id", osId);
  if (error) return { ok: false, message: error.message };
  return null;
}

/** Tira o cômodo do serviço sem apagar medidas nem fotos. `ativo: true` reativa. */
export async function definirAmbienteAtivo(
  osId: string,
  ambienteId: string,
  ativo: boolean,
): Promise<ActionResult> {
  try {
    const { supabase } = await requireAuth();
    const bloqueio = await verificarOsFluxoLiberado(supabase, osId);
    if (bloqueio) return bloqueio;

    const { data: os, error: osErr } = await supabase
      .from("ordens_servico")
      .select("id, etapa_atual, valor_comercial, valor_projeto, valor_final")
      .eq("id", osId)
      .single();

    if (osErr || !os) {
      return { ok: false, message: osErr?.message ?? "Work order not found" };
    }

    if (parseOsStage(os.etapa_atual as string) === "completed") {
      return { ok: false, message: "Work order is already completed" };
    }

    const { data: existing, error: listErr } = await supabase
      .from("os_ambientes")
      .select("id, ativo, instalacao_status, valor_comercial")
      .eq("ordem_servico_id", osId);

    if (listErr) return { ok: false, message: listErr.message };

    const lista = existing ?? [];
    const alvo = lista.find((row) => row.id === ambienteId);
    if (!alvo) return { ok: false, message: "Environment not found" };

    if (!ativo && alvo.instalacao_status === "completed") {
      return { ok: false, message: "Environment already installed" };
    }

    if (!ativo) {
      const outrosAtivos = lista.filter(
        (row) => row.id !== ambienteId && row.ativo !== false,
      );
      if (outrosAtivos.length === 0) {
        return { ok: false, message: "Keep at least one active environment" };
      }
    }

    const somaAntes = somaParciaisAmbientes(lista);

    const { data: updated, error: updErr } = await supabase
      .from("os_ambientes")
      .update({ ativo })
      .eq("id", ambienteId)
      .eq("ordem_servico_id", osId)
      .select("id");

    if (updErr) return { ok: false, message: updErr.message };
    if (!updated?.length) {
      return {
        ok: false,
        message: "Could not update the environment. Check permissions.",
      };
    }

    const somaDepois = somaParciaisAmbientes(
      lista.map((row) =>
        row.id === ambienteId ? { ...row, ativo } : row,
      ),
    );
    const totais = await aplicarPatchTotaisAmbientes(
      supabase,
      osId,
      {
        etapa_atual: os.etapa_atual as string,
        valor_comercial: os.valor_comercial as number | null,
        valor_projeto: os.valor_projeto as number | null,
        valor_final: os.valor_final as number | null,
      },
      somaAntes,
      somaDepois,
    );
    if (totais) return totais;

    revalidateOs(osId);
    return { ok: true, id: osId };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : "Error updating environment",
    };
  }
}

export async function validarFotosVisitaObrigatorias(
  supabase: Awaited<ReturnType<typeof createClient>>,
  osId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [{ data: ambientes }, { data: anexos }] = await Promise.all([
    supabase
      .from("os_ambientes")
      .select("id, nome")
      .eq("ordem_servico_id", osId)
      .eq("ativo", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("os_anexos")
      .select("os_ambiente_id")
      .eq("ordem_servico_id", osId)
      .eq("tipo", OS_ANEXO_TIPO_VISITA),
  ]);

  const listaAnexos = anexos ?? [];
  const listaAmbientes = ambientes ?? [];

  if (listaAmbientes.length === 0) {
    if (listaAnexos.length === 0) {
      return {
        ok: false,
        message: "Add at least one visit photo before finishing",
      };
    }
    return { ok: true };
  }

  for (const amb of listaAmbientes) {
    const count = listaAnexos.filter(
      (a) => a.os_ambiente_id === amb.id,
    ).length;
    if (count === 0) {
      const nome = (amb.nome as string)?.trim() || "Environment";
      return {
        ok: false,
        message: `${nome}: add at least one photo (required for project)`,
      };
    }
  }

  return { ok: true };
}
