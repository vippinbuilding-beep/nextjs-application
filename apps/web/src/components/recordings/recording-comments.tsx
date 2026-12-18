"use client";

import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/providers/auth-provider";
import { UserAvatar } from "@/components/ui/user-avatar";
import { recordingRepository } from "@vippin/supabase/factories/repository-factory";
import { toast } from "@/lib/toast";
import {
  RECORDING_LIMITS,
  validateRecordingComment,
} from "@vippin/core/domain/recording";
import type { RecordingComment } from "@vippin/core/models/recording";
import { Button } from "@vippin/ui/button";
import { cn } from "@vippin/ui/lib/utils";
import { Textarea } from "@vippin/ui/textarea";

const COUNTER_THRESHOLD = 1800;

interface RecordingCommentsProps {
  recordingId: string;
  isOwner: boolean;
}

/**
 * Flat comments list for recordings (max 2000 chars, author or owner can delete).
 * Animates only newly submitted comments.
 */
export function RecordingComments({ recordingId, isOwner }: RecordingCommentsProps) {
  const { user } = useAuth();
  const currentUserId = user?.id ?? null;

  const [comments, setComments] = useState<RecordingComment[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [newCommentIds, setNewCommentIds] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    setLoadError(null);
    setComments(null);
    try {
      setComments(await recordingRepository.listComments(recordingId));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Não foi possível carregar os comentários."
      );
    }
  }, [recordingId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const problem = validateRecordingComment(body);
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const created = await recordingRepository.addComment(recordingId, body.trim());
      setBody("");
      setNewCommentIds((prev) => new Set(prev).add(created.id));
      setComments((prev) => (prev ? [created, ...prev] : [created]));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível enviar o comentário.";
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(commentId: string) {
    setDeletingId(commentId);
    try {
      await recordingRepository.deleteComment(commentId);
      setComments((prev) => (prev ? prev.filter((item) => item.id !== commentId) : prev));
      toast.success("Comentário apagado.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Não foi possível apagar o comentário."
      );
    } finally {
      setDeletingId(null);
    }
  }

  const showCounter = body.length >= COUNTER_THRESHOLD;

  return (
    <section className="flex flex-col gap-6" aria-label="Comentários">
      <div className="flex items-baseline gap-3">
        <h2 className="text-xl font-semibold">Comentários</h2>
        {comments && comments.length > 0 && (
          <span className="text-muted-foreground text-sm tabular-nums">{comments.length}</span>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3">
        <Textarea
          value={body}
          onChange={(e) => {
            setBody(e.target.value.slice(0, RECORDING_LIMITS.commentMaxLength));
            if (formError) setFormError(null);
          }}
          maxLength={RECORDING_LIMITS.commentMaxLength}
          placeholder="Deixe sua dúvida ou comentário sobre a gravação"
          aria-label="Escreva um comentário"
          className="min-h-24"
          disabled={submitting}
        />

        <div className="flex items-center justify-between gap-3">
          <div className="min-h-5">
            {formError ? (
              <p className="text-destructive text-sm" role="alert">
                {formError}
              </p>
            ) : showCounter ? (
              <p
                className={cn(
                  "text-xs tabular-nums",
                  body.length >= RECORDING_LIMITS.commentMaxLength
                    ? "text-destructive"
                    : "text-muted-foreground"
                )}
              >
                {body.length}/{RECORDING_LIMITS.commentMaxLength}
              </p>
            ) : null}
          </div>

          <Button type="submit" disabled={submitting || !body.trim()}>
            {submitting ? "Enviando..." : "Comentar"}
          </Button>
        </div>
      </form>

      {loadError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm" role="alert">
            {loadError}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            Tentar de novo
          </Button>
        </div>
      ) : comments === null ? (
        <ul className="flex flex-col gap-5" aria-label="Carregando comentários">
          {[1, 2, 3].map((item) => (
            <li key={item} className="flex items-start gap-3">
              <div className="bg-muted size-10 shrink-0 animate-pulse rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <div className="bg-muted h-4 w-36 animate-pulse rounded-md" />
                <div className="bg-muted h-4 w-full max-w-md animate-pulse rounded-md" />
              </div>
            </li>
          ))}
        </ul>
      ) : comments.length === 0 ? (
        <p className="text-muted-foreground text-base">Seja o primeiro a comentar.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {comments.map((comment) => {
            const canDelete = isOwner || (currentUserId != null && comment.userId === currentUserId);
            const isNew = newCommentIds.has(comment.id);
            const relativeDate = formatDistanceToNow(comment.createdAt, {
              addSuffix: true,
              locale: ptBR,
            });

            return (
              <li
                key={comment.id}
                className={cn(
                  "flex items-start gap-3.5 py-5 first:pt-1",
                  isNew && "animate-in fade-in slide-in-from-top-2 duration-200"
                )}
              >
                <UserAvatar
                  userId={comment.userId}
                  name={comment.authorName}
                  avatarUrl={comment.authorAvatarUrl}
                  size="md"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <span className="font-semibold">{comment.authorName}</span>
                      <time
                        dateTime={comment.createdAt.toISOString()}
                        className="text-muted-foreground text-xs"
                      >
                        {relativeDate}
                      </time>
                    </div>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deletingId === comment.id}
                        onClick={() => void handleDelete(comment.id)}
                        className="text-muted-foreground hover:text-destructive -mr-2 h-8 px-2"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                        Apagar
                      </Button>
                    )}
                  </div>
                  <p className="max-w-[65ch] text-base leading-relaxed whitespace-pre-line break-words">
                    {comment.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
