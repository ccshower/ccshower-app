"use client";

import { useRef, useState, useTransition } from "react";

import { OsAmbienteAtivoButton } from "@/components/ordens-servico/os-ambiente-ativo-button";
import { OsAmbientesAnexosFileGrouped } from "@/components/ordens-servico/os-ambientes-anexos-file-grouped";
import { groupAnexosByAmbiente, isAmbienteAtivo } from "@/lib/ordens-servico/os-ambientes";
import {
  ambienteInstalacaoFromRow,
  isAmbienteInstalacaoBloqueado,
  isAmbienteInstalacaoConcluido,
  isAmbienteProjetoEditavel,
  osTemRetornoInstalacaoParcial,
} from "@/lib/ordens-servico/os-ambiente-instalacao";
import { uploadCncViaApi } from "@/lib/ordens-servico/upload-cnc-client";
import { t } from "@/lib/i18n";
import type { OrdemServicoWithRelations, OsAnexoComUrl } from "@/lib/types/database";

const sectionLabel =
  "text-[10px] font-semibold uppercase tracking-[0.1em] text-cc-muted";

const CNC_ACCEPT =
  ".nc,.txt,.tap,.gcode,.pdf,.dxf,.dwg,application/pdf,text/plain";

type Props = {
  ordem: OrdemServicoWithRelations;
  disabled?: boolean;
  onAtualizado: () => void;
  onMessage?: (message: string | null) => void;
};

/** Upload e listagem de CNC por ambiente — etapa Projeto. */
export function OsAmbientesCncProjectPanel({
  ordem,
  disabled = false,
  onAtualizado,
  onMessage,
}: Props) {
  const ambientes = ordem.ambientes ?? [];
  const anexosCnc: OsAnexoComUrl[] =
    ordem.anexos_cnc?.length
      ? ordem.anexos_cnc
      : ordem.anexo_cnc
        ? [ordem.anexo_cnc]
        : [];

  const [pendingAmbienteId, setPendingAmbienteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingAmbienteIdRef = useRef<string | null>(null);

  const useMultiAmbiente = ambientes.length > 0;
  const retornoParcial = osTemRetornoInstalacaoParcial(ambientes);
  const { groups, orphans } = groupAnexosByAmbiente(anexosCnc, ambientes);

  function openPicker(ambienteId: string | null) {
    pendingAmbienteIdRef.current = ambienteId;
    fileRef.current?.click();
  }

  function onFilesSelected(files: FileList | null) {
    const list = files?.length ? Array.from(files) : [];
    if (fileRef.current) fileRef.current.value = "";
    if (list.length === 0) return;

    const ambienteId = pendingAmbienteIdRef.current;
    setPendingAmbienteId(ambienteId);

    startTransition(async () => {
      try {
        onMessage?.(null);
        setFeedback(null);
        const r = await uploadCncViaApi(ordem.id, list, ambienteId);
        if (!r.ok) {
          onMessage?.(r.message);
          return;
        }
        setFeedback(
          t("os.workspace.project.cncUploaded", {
            count: String(r.count ?? list.length),
          }),
        );
        onAtualizado();
      } catch (e) {
        onMessage?.(
          e instanceof Error ? e.message : "Erro inesperado no upload do Desenho Técnico",
        );
      } finally {
        pendingAmbienteIdRef.current = null;
        setPendingAmbienteId(null);
      }
    });
  }

  return (
    <section className="rounded-sm border border-cc-border/80 bg-cc-surface/30 p-3">
      <p className={sectionLabel}>{t("os.workspace.project.cncTitle")}</p>
      <p className="mt-1 text-xs font-light text-cc-muted">
        {useMultiAmbiente
          ? t("os.workspace.project.cncPerAmbienteHint")
          : t("os.workspace.project.cncHint")}
      </p>

      {retornoParcial ? (
        <p className="mt-2 rounded-sm border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {t("os.workspace.project.partialInstallReturnHint")}
        </p>
      ) : null}

      {feedback ? (
        <p className="mt-2 rounded-sm border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {feedback}
        </p>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        multiple
        accept={CNC_ACCEPT}
        className="hidden"
        disabled={disabled || pending}
        onChange={(e) => onFilesSelected(e.target.files)}
      />

      {useMultiAmbiente ? (
        <ul className="mt-3 space-y-3">
          {ambientes.map((amb) => {
            const files = groups.find((g) => g.ambienteId === amb.id)?.fotos ?? [];
            const instalacao = ambienteInstalacaoFromRow(amb);
            const editavel = isAmbienteProjetoEditavel(amb, ambientes);
            const concluido = isAmbienteInstalacaoConcluido(amb);
            const bloqueado = isAmbienteInstalacaoBloqueado(amb);
            const fora = !isAmbienteAtivo(amb);
            const cardLocked = disabled || pending || !editavel || fora;
            const podeDesabilitar = ambientes.filter(isAmbienteAtivo).length > 1;

            return (
              <li
                key={amb.id}
                className={`rounded-sm border p-3 shadow-sheet ${
                  fora
                    ? "border-dashed border-cc-border bg-cc-surface/40"
                    : !editavel
                      ? "border-cc-border/60 bg-white/80 opacity-80"
                      : "border-cc-border bg-white/80"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-sm font-medium ${fora ? "text-cc-muted" : "text-cc-ink"}`}>
                    {amb.nome}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {fora ? (
                      <span className="rounded-ds bg-cc-canvas px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cc-muted">
                        {t("os.ambientes.disabledBadge")}
                      </span>
                    ) : null}
                    <OsAmbienteAtivoButton
                      osId={ordem.id}
                      ambienteId={amb.id}
                      nome={amb.nome}
                      ativo={!fora}
                      canDisable={podeDesabilitar}
                      disabled={concluido && !fora}
                      onChanged={onAtualizado}
                      onError={(message) => onMessage?.(message)}
                    />
                    {concluido ? (
                      <span className="rounded-ds bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                        {t("os.workspace.project.ambienteInstalado")}
                      </span>
                    ) : null}
                    {bloqueado ? (
                      <span className="rounded-ds bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">
                        {t("os.workspace.installation.ambienteStatus.blocked")}
                      </span>
                    ) : null}
                    {files.length > 0 ? (
                      <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-cc-muted">
                        {t("os.workspace.project.cncFileCount", {
                          count: String(files.length),
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>
                {bloqueado && instalacao.bloqueio_motivo ? (
                  <p className="mt-1 text-xs text-amber-800">
                    {instalacao.bloqueio_categoria}: {instalacao.bloqueio_motivo}
                    {instalacao.bloqueio_observacao
                      ? ` — ${instalacao.bloqueio_observacao}`
                      : ""}
                  </p>
                ) : null}
                {amb.especificacoes?.trim() ? (
                  <p className="mt-1 whitespace-pre-wrap text-xs font-light text-cc-deep">
                    {amb.especificacoes}
                  </p>
                ) : null}

                {files.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {files.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-sm border border-cc-border/70 bg-cc-surface/40 px-2 py-1.5"
                      >
                        <p className="min-w-0 truncate text-sm font-light text-cc-ink">
                          {item.nome_arquivo}
                        </p>
                        {item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 text-xs font-medium text-cc-deep underline"
                          >
                            {t("os.workspace.project.cncOpen")}
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-cc-muted">
                    {fora
                      ? t("os.ambientes.disabledHint")
                      : t("os.workspace.project.cncNoneForAmbiente")}
                  </p>
                )}

                {fora && files.length > 0 ? (
                  <p className="mt-2 text-xs text-cc-muted">
                    {t("os.ambientes.disabledHint")}
                  </p>
                ) : null}

                {fora ? null : (
                <button
                  type="button"
                  disabled={cardLocked}
                  onClick={() => openPicker(amb.id)}
                  className="mt-3 w-full rounded-sm border border-dashed border-cc-border px-3 py-2.5 text-xs font-medium uppercase tracking-[0.08em] text-cc-muted hover:border-cc-blue-soft hover:bg-cc-blue-soft/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {!editavel
                    ? t("os.workspace.project.ambienteInstaladoLocked")
                    : pending && pendingAmbienteId === amb.id
                      ? t("os.workspace.project.cncUploading")
                      : t("os.workspace.project.cncUploadForAmbiente")}
                </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          {anexosCnc.length > 0 ? (
            <div className="mt-3">
              <OsAmbientesAnexosFileGrouped ambientes={[]} anexos={anexosCnc} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-cc-muted">{t("os.workspace.project.cncNone")}</p>
          )}
          <button
            type="button"
            disabled={disabled || pending}
            onClick={() => openPicker(null)}
            className="mt-3 w-full rounded-sm border border-cc-border bg-white py-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-cc-deep hover:bg-cc-border-light disabled:opacity-40"
          >
            {pending
              ? t("os.workspace.project.cncUploading")
              : anexosCnc.length > 0
                ? t("os.workspace.project.cncAdd")
                : t("os.workspace.project.cncUpload")}
          </button>
        </>
      )}

      {useMultiAmbiente && orphans.length > 0 ? (
        <div className="mt-4 border-t border-cc-border pt-3">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-cc-muted">
            {t("os.workspace.project.cncGeneral")}
          </p>
          <div className="mt-2">
            <OsAmbientesAnexosFileGrouped ambientes={[]} anexos={orphans} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
