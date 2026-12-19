"use client";

import { CornerUpLeft, ImagePlus, Loader2, SendHorizontal, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useCommunity } from "@/components/community/community-context";
import { UserAvatar } from "@/components/ui/user-avatar";
import { mentionToken } from "@/lib/community/format";
import { toast } from "@/lib/toast";
import {
  COMMUNITY_IMAGE_ACCEPT,
  COMMUNITY_LIMITS,
  validatePostBody,
} from "@vippin/core/domain/community";
import type {
  CommunityAttachment,
  CommunityPerson,
  CommunityPost,
} from "@vippin/core/models/community";
import { communityRepository } from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";

interface PendingImage {
  key: string;
  previewUrl: string;
  attachment?: CommunityAttachment;
  failed?: boolean;
}

interface CommunityComposerProps {
  channelId: string;
  /** Mensagem sendo respondida (faixa "Respondendo a…" acima do campo). */
  replyTo?: CommunityPost;
  onCancelReply?: () => void;
  placeholder: string;
  /** Texto no lugar do campo quando o usuário não pode publicar. */
  disabledReason?: string;
  autoFocus?: boolean;
  onPosted: (post: CommunityPost) => void;
}

/** Trecho `@algo` logo antes do cursor (ativa o autocomplete). */
const MENTION_QUERY = /(?:^|\s)@([\p{L}\p{N}._-]{0,30})$/u;

export function CommunityComposer({
  channelId,
  replyTo,
  onCancelReply,
  placeholder,
  disabledReason,
  autoFocus,
  onPosted,
}: CommunityComposerProps) {
  const { areaId, userId, people, rememberPeople } = useCommunity();
  const [body, setBody] = useState("");
  const [images, setImages] = useState<PendingImage[]>([]);
  const [sending, setSending] = useState(false);
  const [mentioned, setMentioned] = useState<Map<string, CommunityPerson>>(() => new Map());
  const [query, setQuery] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<CommunityPerson[]>([]);
  const [highlight, setHighlight] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Ao escolher "Responder", o campo ganha o foco.
  const replyToId = replyTo?.id;
  useEffect(() => {
    if (replyToId) textareaRef.current?.focus();
  }, [replyToId]);

  const uploading = images.some((image) => !image.attachment && !image.failed);
  const readyAttachments = images.flatMap((image) => (image.attachment ? [image.attachment] : []));

  // Libera os previews locais ao sair.
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(
    () => () => imagesRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl)),
    []
  );

  // Autocomplete: busca com um respiro curto enquanto digita.
  useEffect(() => {
    if (query === null) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      communityRepository
        .searchPeople(areaId, query)
        .then((found) => {
          if (cancelled) return;
          setSuggestions(found);
          setHighlight(0);
          rememberPeople(found);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, areaId, rememberPeople]);

  const showSuggestions = query !== null && suggestions.length > 0;

  function updateQuery(value: string, caret: number) {
    const match = MENTION_QUERY.exec(value.slice(0, caret));
    setQuery(match ? match[1]! : null);
  }

  function pickSuggestion(person: CommunityPerson) {
    const textarea = textareaRef.current;
    const caret = textarea?.selectionStart ?? body.length;
    const before = body.slice(0, caret).replace(/@[\p{L}\p{N}._-]*$/u, "");
    const token = `${mentionToken(person)} `;
    const next = before + token + body.slice(caret);
    setBody(next);
    setMentioned((current) => new Map(current).set(person.id, person));
    setQuery(null);
    requestAnimationFrame(() => {
      const position = before.length + token.length;
      textarea?.focus();
      textarea?.setSelectionRange(position, position);
    });
  }

  function addFiles(files: FileList | null) {
    if (!files) return;
    const room = COMMUNITY_LIMITS.attachmentsMax - images.length;
    const list = Array.from(files).slice(0, Math.max(room, 0));
    if (files.length > list.length) {
      toast.error(`Você pode anexar até ${COMMUNITY_LIMITS.attachmentsMax} imagens.`);
    }

    for (const file of list) {
      if (!file.type.startsWith("image/")) {
        toast.error("Envie só imagens.");
        continue;
      }
      if (file.size > COMMUNITY_LIMITS.imageMaxBytes) {
        toast.error(`${file.name}: imagem muito grande (máximo 10 MB).`);
        continue;
      }
      const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
      const previewUrl = URL.createObjectURL(file);
      setImages((current) => [...current, { key, previewUrl }]);
      communityRepository
        .uploadImage(channelId, file)
        .then((attachment) => {
          setImages((current) =>
            current.map((image) => (image.key === key ? { ...image, attachment } : image))
          );
        })
        .catch((err: unknown) => {
          toast.error(err instanceof Error ? err.message : "Não foi possível enviar a imagem.");
          setImages((current) =>
            current.map((image) => (image.key === key ? { ...image, failed: true } : image))
          );
        });
    }
  }

  function removeImage(key: string) {
    setImages((current) => {
      const target = current.find((image) => image.key === key);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((image) => image.key !== key);
    });
  }

  async function send() {
    if (sending || uploading) return;
    const error = validatePostBody(body, readyAttachments.length);
    if (error) {
      if (body.trim() || readyAttachments.length) toast.error(error);
      return;
    }

    // Só vale a menção cujo `@` ainda está no texto.
    const mentions = [...mentioned.values()]
      .filter((person) => body.includes(mentionToken(person)))
      .map((person) => person.id);

    setSending(true);
    try {
      const post = await communityRepository.createPost({
        areaId,
        channelId,
        authorId: userId,
        replyToId,
        body,
        attachments: readyAttachments,
        mentions,
      });
      images.forEach((image) => URL.revokeObjectURL(image.previewUrl));
      setBody("");
      setImages([]);
      setMentioned(new Map());
      setQuery(null);
      onCancelReply?.();
      onPosted(post);
      textareaRef.current?.focus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível enviar.");
    } finally {
      setSending(false);
    }
  }

  const isTouch = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    []
  );

  if (disabledReason) {
    return (
      <div className="border-t border-border px-4 py-4 sm:px-6">
        <p className="text-muted-foreground bg-muted rounded-2xl px-4 py-3 text-sm">
          {disabledReason}
        </p>
      </div>
    );
  }

  const tooLong = body.length > COMMUNITY_LIMITS.postBodyMax;
  const canSend = !sending && !uploading && !tooLong && Boolean(body.trim() || readyAttachments.length);

  return (
    <div className="relative border-t border-border px-3 py-3 sm:px-6">
      {replyTo && (
        <div className="animate-in fade-in-0 slide-in-from-bottom-1 mb-2 flex items-center gap-2 pl-2 text-sm duration-150 ease-spring">
          <CornerUpLeft className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <p className="text-muted-foreground min-w-0 flex-1 truncate">
            Respondendo a{" "}
            <strong className="text-foreground font-semibold">
              {people.get(replyTo.authorId)?.name ?? "…"}
            </strong>
          </p>
          <button
            type="button"
            onClick={() => {
              onCancelReply?.();
              textareaRef.current?.focus();
            }}
            aria-label="Cancelar resposta"
            className="text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring mouse:hover:bg-accent mouse:hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      {showSuggestions && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Mencionar"
          className="bg-popover text-popover-foreground animate-in fade-in-0 slide-in-from-bottom-1 absolute right-3 bottom-full left-3 z-20 mb-2 flex max-w-sm flex-col rounded-2xl border border-border p-1.5 shadow-elevated-lg duration-150 sm:left-6"
        >
          {suggestions.map((person, index) => (
            <li key={person.id} role="option" aria-selected={index === highlight}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickSuggestion(person)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm",
                  index === highlight ? "bg-accent" : "hover:bg-accent"
                )}
              >
                <UserAvatar
                  userId={person.id}
                  name={person.name}
                  avatarPath={person.avatarPath}
                  avatarUrl={person.avatarUrl}
                  size="xs"
                />
                <span className="min-w-0 flex-1 truncate font-medium">{person.name}</span>
                {person.slug && (
                  <span className="text-muted-foreground truncate">@{person.slug}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {images.length > 0 && (
        <ul className="mb-2 flex gap-2 overflow-x-auto pb-1">
          {images.map((image) => (
            <li key={image.key} className="relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.previewUrl}
                alt=""
                className={cn(
                  "size-16 rounded-xl object-cover",
                  (!image.attachment || image.failed) && "opacity-50"
                )}
              />
              {!image.attachment && !image.failed && (
                <Loader2 className="absolute inset-0 m-auto size-5 animate-spin" aria-label="Enviando" />
              )}
              <button
                type="button"
                onClick={() => removeImage(image.key)}
                aria-label="Remover imagem"
                className="bg-background absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full border border-border"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="bg-card flex items-end gap-1 rounded-2xl border border-input p-1.5 focus-within:border-ring focus-within:ring-4 focus-within:ring-ring/20">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 shrink-0"
          aria-label="Anexar imagem"
          disabled={images.length >= COMMUNITY_LIMITS.attachmentsMax}
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus className="size-5" />
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={COMMUNITY_IMAGE_ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <textarea
          ref={textareaRef}
          value={body}
          rows={1}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-invalid={tooLong || undefined}
          aria-autocomplete="list"
          aria-controls={showSuggestions ? listId : undefined}
          onChange={(event) => {
            setBody(event.target.value);
            updateQuery(event.target.value, event.target.selectionStart);
          }}
          onClick={(event) => updateQuery(body, event.currentTarget.selectionStart)}
          onBlur={() => setQuery(null)}
          onPaste={(event) => {
            if (event.clipboardData.files.length > 0) {
              event.preventDefault();
              addFiles(event.clipboardData.files);
            }
          }}
          onKeyDown={(event) => {
            if (showSuggestions) {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setHighlight((value) => (value + 1) % suggestions.length);
                return;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlight((value) => (value - 1 + suggestions.length) % suggestions.length);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                pickSuggestion(suggestions[highlight]!);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setQuery(null);
                return;
              }
            }
            if (event.key === "Escape" && replyTo) {
              event.preventDefault();
              onCancelReply?.();
              return;
            }
            // No teclado físico, Enter envia e Shift+Enter quebra a linha.
            if (event.key === "Enter" && !event.shiftKey && !isTouch && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="placeholder:text-muted-foreground field-sizing-content max-h-48 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none md:text-sm"
        />
        <Button
          type="button"
          size="icon"
          className="size-10 shrink-0"
          aria-label="Enviar"
          disabled={!canSend}
          onClick={() => void send()}
        >
          {sending ? <Loader2 className="size-5 animate-spin" /> : <SendHorizontal className="size-5" />}
        </Button>
      </div>
      {tooLong && (
        <p className="text-destructive mt-1.5 text-sm" role="alert">
          A mensagem pode ter no máximo {COMMUNITY_LIMITS.postBodyMax} caracteres.
        </p>
      )}
    </div>
  );
}
