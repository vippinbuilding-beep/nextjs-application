"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { MemberAreaCover } from "@/components/member-area/member-area-cover";
import { MemberAreaGalleryEditor } from "@/components/member-area/member-area-gallery-editor";
import { ImageUploadField } from "@/components/ui/file-upload-field";
import { getMemberAreaLogoUrl } from "@/lib/supabase/storage";
import { toast } from "@/lib/toast";
import {
  MEMBER_AREA_COVER_ACCEPT,
  MEMBER_AREA_LIMITS,
  buttonColorStyle,
  normalizeButtonColor,
  validateMemberAreaName,
} from "@vippin/core/domain/member-area";
import type { MemberArea } from "@vippin/core/models/member-area";
import { memberAreaRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { Card } from "@vippin/ui/card";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
import { FormSection } from "@vippin/ui/page-shell";
import { Textarea } from "@vippin/ui/textarea";
import { CROP_COVER, CROP_SQUARE, useImageCrop } from "@/components/ui/image-crop-dialog";

interface MemberAreaFormProps {
  creatorId: string;
  area: MemberArea | null;
  onSaved: (area: MemberArea) => void;
}

/** Ready-made colors for the buttons; null = Vippin's default yellow. */
const BUTTON_COLORS: { label: string; value: string | null }[] = [
  { label: "Amarelo (padrão)", value: null },
  { label: "Verde", value: "#22c55e" },
  { label: "Azul", value: "#3b82f6" },
  { label: "Vermelho", value: "#ef4444" },
  { label: "Laranja", value: "#f97316" },
];

function validateCoverFile(file: File): string | null {
  if (!file.type.startsWith("image/")) {
    return "A capa precisa ser PNG, JPG, WEBP ou GIF.";
  }
  if (file.size > MEMBER_AREA_LIMITS.coverMaxBytes) {
    return "A capa pode ter no máximo 5 MB.";
  }
  return null;
}

export function MemberAreaForm({ creatorId, area, onSaved }: MemberAreaFormProps) {
  const { withCrop, cropDialog } = useImageCrop();
  const [name, setName] = useState(area?.name ?? "");
  const [description, setDescription] = useState(area?.description ?? "");
  const [rules, setRules] = useState(area?.rules ?? "");
  const [buttonColor, setButtonColor] = useState<string | null>(area?.buttonColor ?? null);
  const isCustomColor = buttonColor !== null && !BUTTON_COLORS.some((option) => option.value === buttonColor);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const nameError = validateMemberAreaName(name);
    if (nameError) {
      setError(nameError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      let saved = await memberAreaRepository.save(creatorId, {
        name,
        description,
        rules,
        // Only sent when it changes, so the rest of the form keeps saving even
        // before the `button_color` column exists in the database.
        ...(buttonColor !== (area?.buttonColor ?? null) && { buttonColor }),
      });
      if (coverFile) {
        saved = await memberAreaRepository.uploadCover(saved.id, coverFile);
        setCoverFile(null);
      }
      if (logoFile) {
        saved = await memberAreaRepository.uploadLogo(saved.id, logoFile);
        setLogoFile(null);
      }
      onSaved(saved);
      toast.success(area ? "Área atualizada." : "Área criada. Agora crie um plano.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível salvar a área.";
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <Card className="px-6 py-6 sm:px-10 sm:py-8">
        <FormSection
          title="Capa"
          description="Aparece no topo da página dos planos e em Minhas áreas."
        >
          {(coverPreview || area?.coverPath) && (
            <MemberAreaCover
              areaId={area?.id ?? "nova"}
              coverPath={area?.coverPath}
              previewUrl={coverPreview}
              className="max-w-md"
            />
          )}
          {cropDialog}
          <ImageUploadField
            id="member-area-cover"
            accept={MEMBER_AREA_COVER_ACCEPT}
            file={coverFile}
            onFileChange={withCrop(CROP_COVER, setCoverFile)}
            validate={validateCoverFile}
            onValidationError={setError}
            existingFileName={area?.coverPath && !coverFile ? "Capa atual" : null}
            hint="PNG, JPG, WEBP ou GIF até 5 MB, de preferência na horizontal (16:9)."
            disabled={submitting}
          />
        </FormSection>

        <FormSection
          title="Logo da comunidade"
          description="Aparece na barra das áreas, como o ícone de um servidor no Discord."
        >
          {(logoPreview || area?.logoPath) && (
            <span className="bg-card relative block size-20 overflow-hidden rounded-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element -- blob preview or small API image */}
              <img
                src={logoPreview ?? getMemberAreaLogoUrl(area!.id, area!.logoPath)}
                alt=""
                className="size-full object-cover"
              />
            </span>
          )}
          <ImageUploadField
            id="member-area-logo"
            accept={MEMBER_AREA_COVER_ACCEPT}
            file={logoFile}
            onFileChange={withCrop(CROP_SQUARE, setLogoFile)}
            validate={validateCoverFile}
            onValidationError={setError}
            existingFileName={area?.logoPath && !logoFile ? "Logo atual" : null}
            hint="Imagem quadrada, PNG, JPG ou WEBP até 5 MB."
            disabled={submitting}
          />
        </FormSection>

        <FormSection
          title="Cor dos botões"
          description="Pinta os botões principais da sua área de membros, como Assistir agora."
        >
          <div className="flex flex-wrap items-center gap-3" role="radiogroup" aria-label="Cor dos botões">
            {BUTTON_COLORS.map((option) => {
              const selected = buttonColor === option.value;
              return (
                <button
                  key={option.label}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={option.label}
                  title={option.label}
                  onClick={() => setButtonColor(option.value)}
                  disabled={submitting}
                  className={cn(
                    "size-9 rounded-full outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
                    selected && "ring-foreground ring-offset-background ring-2 ring-offset-2",
                  )}
                  style={{ backgroundColor: option.value ?? "#ffe502" }}
                />
              );
            })}
            <label className="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-sm transition-colors">
              <input
                type="color"
                value={buttonColor ?? "#ffe502"}
                onChange={(e) => setButtonColor(normalizeButtonColor(e.target.value))}
                disabled={submitting}
                aria-label="Escolher outra cor"
                className={cn(
                  "size-9 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
                  "[&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0",
                  isCustomColor && "ring-foreground ring-offset-background ring-2 ring-offset-2",
                )}
              />
              Outra cor
            </label>
          </div>
          <div style={buttonColorStyle(buttonColor) as CSSProperties | undefined}>
            <span className="bg-primary text-primary-foreground inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold">
              Assistir agora
            </span>
          </div>
        </FormSection>

        <FormSection
          title="Nome e descrição"
          description="O que a pessoa ganha ao entrar na sua comunidade."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-area-name">Nome da área</Label>
            <Input
              id="member-area-name"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, MEMBER_AREA_LIMITS.name.max))}
              maxLength={MEMBER_AREA_LIMITS.name.max}
              placeholder="Ex.: Clube do canal"
              required
              disabled={submitting}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-area-description">Descrição (opcional)</Label>
            <Textarea
              id="member-area-description"
              value={description}
              onChange={(e) =>
                setDescription(e.target.value.slice(0, MEMBER_AREA_LIMITS.descriptionMax))
              }
              className="min-h-32"
              maxLength={MEMBER_AREA_LIMITS.descriptionMax}
              placeholder="Encontros ao vivo toda semana, vídeos e um espaço para trocar ideia."
              disabled={submitting}
            />
            <p className="text-muted-foreground text-right text-xs">
              {description.length}/{MEMBER_AREA_LIMITS.descriptionMax}
            </p>
          </div>
        </FormSection>

        <FormSection
          title="Regras"
          description="Combinados da comunidade. Aparecem para quem vai entrar."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-area-rules">Regras (opcional)</Label>
            <Textarea
              id="member-area-rules"
              value={rules}
              onChange={(e) => setRules(e.target.value.slice(0, MEMBER_AREA_LIMITS.rulesMax))}
              className="min-h-32"
              maxLength={MEMBER_AREA_LIMITS.rulesMax}
              placeholder="Respeito acima de tudo. Sem spam nem divulgação."
              disabled={submitting}
            />
            <p className="text-muted-foreground text-right text-xs">
              {rules.length}/{MEMBER_AREA_LIMITS.rulesMax}
            </p>
          </div>
        </FormSection>
      </Card>

      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={submitting}>
          {submitting ? "Salvando..." : area ? "Salvar alterações" : "Criar área"}
        </Button>
      </div>
      </form>

      {area && <MemberAreaGalleryEditor areaId={area.id} />}
    </div>
  );
}
