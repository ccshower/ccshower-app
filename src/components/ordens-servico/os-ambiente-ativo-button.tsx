"use client";

import { useState } from "react";

import { definirAmbienteAtivo } from "@/app/ordens-servico/ambientes-actions";
import { t } from "@/lib/i18n";

type Props = {
  osId: string;
  ambienteId: string;
  nome: string;
  ativo: boolean;
  canDisable: boolean;
  disabled?: boolean;
  onChanged: () => void;
  onError?: (message: string) => void;
};

/** Desabilita o cômodo sem apagar medidas nem fotos. */
export function OsAmbienteAtivoButton({
  osId,
  ambienteId,
  nome,
  ativo,
  canDisable,
  disabled = false,
  onChanged,
  onError,
}: Props) {
  const [pending, setPending] = useState(false);
  const locked = disabled || pending || (ativo && !canDisable);

  async function onClick() {
    if (locked) return;
    const next = !ativo;
    if (!next) {
      const label = nome.trim() || t("os.ambientes.roomLabel", { n: "" });
      if (!confirm(t("os.ambientes.confirmDisable", { name: label }))) return;
    }
    setPending(true);
    try {
      const r = await definirAmbienteAtivo(osId, ambienteId, next);
      if (!r.ok) {
        onError?.(r.message);
        return;
      }
      onChanged();
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      disabled={locked}
      title={ativo && !canDisable ? t("os.ambientes.lastActive") : undefined}
      onClick={() => void onClick()}
      className={`rounded-sm border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] disabled:cursor-not-allowed disabled:opacity-40 ${
        ativo
          ? "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
          : "border-cc-border bg-white text-cc-deep hover:bg-cc-border-light"
      }`}
    >
      {pending
        ? t("os.ambientes.saving")
        : ativo
          ? t("os.ambientes.disable")
          : t("os.ambientes.enable")}
    </button>
  );
}
