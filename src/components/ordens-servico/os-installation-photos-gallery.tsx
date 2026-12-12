"use client";

import { useEffect, useState } from "react";

import { listarFotosInstalacao } from "@/app/ordens-servico/instalacao-actions";
import {
  OsAmbientesPhotosGrouped,
  useVisitPhotosGrouped,
} from "@/components/ordens-servico/os-ambientes-photos-grouped";
import { OsVisitPhotosPreviewDialog } from "@/components/ordens-servico/os-visit-photos-preview-dialog";
import { t } from "@/lib/i18n";
import type { OsAmbiente, OsAnexoComUrl } from "@/lib/types/database";

type SectionProps = {
  fotos: OsAnexoComUrl[];
  ambientes: OsAmbiente[];
};

/** Fotos gravadas na instalação — visíveis depois que a OS sai da etapa. */
export function OsInstallationPhotosSection({ fotos, ambientes }: SectionProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const { flat } = useVisitPhotosGrouped(fotos, ambientes);

  if (fotos.length === 0) return null;

  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-cc-muted">
        {t("os.workspace.contextInstallationPhotos")}
      </p>
      <div className="mt-2">
        <OsAmbientesPhotosGrouped
          ambientes={ambientes}
          anexos={fotos}
          variant="buttons"
          onPhotoClick={(_item, flatIndex) => {
            setPreviewIndex(flatIndex);
            setPreviewOpen(true);
          }}
        />
      </div>
      <OsVisitPhotosPreviewDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        itens={flat}
        index={previewIndex}
        onIndex={setPreviewIndex}
      />
    </div>
  );
}

/** Carrega as fotos da instalação e as mostra. Não renderiza nada se não houver foto. */
export function OsInstallationPhotosGallery({
  osId,
  ambientes,
}: {
  osId: string;
  ambientes: OsAmbiente[];
}) {
  const [fotos, setFotos] = useState<OsAnexoComUrl[]>([]);

  useEffect(() => {
    let cancelled = false;
    void listarFotosInstalacao(osId).then((r) => {
      if (cancelled || r.error) return;
      setFotos(r.fotos);
    });
    return () => {
      cancelled = true;
    };
  }, [osId]);

  return <OsInstallationPhotosSection fotos={fotos} ambientes={ambientes} />;
}
