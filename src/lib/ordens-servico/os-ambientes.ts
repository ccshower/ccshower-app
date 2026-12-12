import { moneyInputFromNumber } from "@/lib/ordens-servico/financial-workspace";
import { parseValorEtapaInput } from "@/lib/ordens-servico/os-valores-etapa";
import type { OsAmbiente, OsAnexoComUrl } from "@/lib/types/database";

export const OS_AMBIENTES_MAX = 10;

export type OsAmbienteFormRow = {
  id: string;
  nome: string;
  especificacoes: string;
  valor_comercial: string;
  /** false = medido, mas fora do serviço. O registro e as fotos permanecem. */
  ativo: boolean;
};

export type AmbientePhotoGroup = {
  ambienteId: string;
  nome: string;
  especificacoes: string | null;
  valor_comercial: number | null;
  fotos: OsAnexoComUrl[];
};

export type VisitPhotoPreviewItem = OsAnexoComUrl & {
  ambienteId: string | null;
  ambienteNome: string | null;
};

/** Agrupa fotos da visita por ambiente; fotos sem vínculo ficam em orphans. */
export function groupVisitPhotosByAmbiente(
  anexos: OsAnexoComUrl[],
  ambientes: OsAmbiente[],
): { groups: AmbientePhotoGroup[]; orphans: OsAnexoComUrl[] } {
  return groupAnexosByAmbiente(anexos, ambientes);
}

/** Agrupa anexos (fotos, CNC, etc.) por ambiente. */
export function groupAnexosByAmbiente(
  anexos: OsAnexoComUrl[],
  ambientes: OsAmbiente[],
): { groups: AmbientePhotoGroup[]; orphans: OsAnexoComUrl[] } {
  const map = new Map<string, OsAnexoComUrl[]>();
  const orphans: OsAnexoComUrl[] = [];

  for (const a of anexos) {
    if (a.os_ambiente_id) {
      const list = map.get(a.os_ambiente_id) ?? [];
      list.push(a);
      map.set(a.os_ambiente_id, list);
    } else {
      orphans.push(a);
    }
  }

  const groups = ambientes.map((amb) => ({
    ambienteId: amb.id,
    nome: amb.nome,
    especificacoes: amb.especificacoes,
    valor_comercial: amb.valor_comercial,
    fotos: map.get(amb.id) ?? [],
  }));

  return { groups, orphans };
}

export function flattenVisitPhotosForPreview(
  groups: AmbientePhotoGroup[],
  orphans: OsAnexoComUrl[],
  generalLabel: string,
): VisitPhotoPreviewItem[] {
  const flat: VisitPhotoPreviewItem[] = [];
  for (const group of groups) {
    for (const foto of group.fotos) {
      flat.push({
        ...foto,
        ambienteId: group.ambienteId,
        ambienteNome: group.nome,
      });
    }
  }
  for (const foto of orphans) {
    flat.push({
      ...foto,
      ambienteId: null,
      ambienteNome: generalLabel,
    });
  }
  return flat;
}

export function isAmbienteAtivo(amb: { ativo?: boolean | null }): boolean {
  return amb.ativo !== false;
}

export function createEmptyAmbienteRow(): OsAmbienteFormRow {
  return {
    id: crypto.randomUUID(),
    nome: "",
    especificacoes: "",
    valor_comercial: "",
    ativo: true,
  };
}

export function ambienteRowFromDb(row: OsAmbiente): OsAmbienteFormRow {
  const n = row.valor_comercial == null ? null : Number(row.valor_comercial);
  return {
    id: row.id,
    nome: row.nome,
    especificacoes: row.especificacoes ?? "",
    valor_comercial:
      n != null && Number.isFinite(n) && n > 0 ? moneyInputFromNumber(n) : "",
    ativo: row.ativo !== false,
  };
}

export function parseAmbienteValorInput(raw: string): number | null {
  const parsed = parseValorEtapaInput(raw);
  if (!parsed.ok) return null;
  return parsed.value;
}

/** Soma dos valores parciais informados nos ambientes (para pré-preencher total da OS). */
export function somaValoresAmbientes(rows: OsAmbienteFormRow[]): number {
  return rows.reduce((acc, row) => {
    if (row.ativo === false) return acc;
    const n = parseAmbienteValorInput(row.valor_comercial);
    if (n == null || n <= 0) return acc;
    return Math.round((acc + n) * 100) / 100;
  }, 0);
}

/** Soma dos parciais dos ambientes que ainda entram no serviço. */
export function somaParciaisAmbientes(
  rows: Array<{ valor_comercial?: number | string | null; ativo?: boolean | null }>,
): number {
  return rows.reduce((acc, row) => {
    if (row.ativo === false) return acc;
    const n =
      typeof row.valor_comercial === "number"
        ? row.valor_comercial
        : Number(row.valor_comercial);
    if (!Number.isFinite(n) || n <= 0) return acc;
    return Math.round((acc + n) * 100) / 100;
  }, 0);
}

/**
 * Quando o total da OS era a soma dos cômodos, acompanha a soma nova.
 * Total negociado (diferente da soma) não é alterado.
 */
export function patchTotaisAoMudarSomaAmbientes(
  os: {
    valor_comercial?: number | string | null;
    valor_projeto?: number | string | null;
    valor_final?: number | string | null;
  },
  somaAntes: number,
  somaDepois: number,
): Record<string, number> {
  if (somaDepois <= 0 || Math.abs(somaAntes - somaDepois) < 0.001) return {};

  const matches = (v: number | string | null | undefined) => {
    if (v == null || v === "") return false;
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) && Math.abs(n - somaAntes) < 0.02;
  };

  const patch: Record<string, number> = {};
  if (matches(os.valor_comercial)) patch.valor_comercial = somaDepois;
  if (matches(os.valor_projeto)) patch.valor_projeto = somaDepois;
  if (matches(os.valor_final)) patch.valor_final = somaDepois;
  return patch;
}

/** Texto da soma para o hint (o `$` já está na tradução). Ex.: "2,500.00". */
export function formatSomaAmbientesUsd(sum: number): string {
  if (sum <= 0) return "";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(sum);
}

/** Valor mascarado para o input de total comercial. Ex.: "$2,500.00". */
export function somaAmbientesMoneyInput(sum: number): string {
  if (sum <= 0) return "";
  return moneyInputFromNumber(sum);
}

export function formatAmbienteValorDisplay(raw: number | null | undefined): string {
  if (raw == null) return "";
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n.toFixed(2);
}
