"use client";

import { CornerUpLeft } from "lucide-react";

import { useCommunity } from "@/components/community/community-context";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { QuoteState } from "@/lib/community/feed";
import { cn } from "@vippin/ui/lib/utils";

/**
 * Mensagem citada acima de uma resposta: avatar pequeno, nome e uma linha do
 * texto. O clique leva até a original (que pode estar fora da página).
 */
export function PostQuote({
  quote,
  onJumpTo,
}: {
  quote: QuoteState;
  onJumpTo?: (postId: string) => void;
}) {
  const { people } = useCommunity();

  const row = "text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm";
  const icon = <CornerUpLeft className="size-3.5 shrink-0" aria-hidden />;

  if (quote.kind !== "post") {
    return (
      <p className={row}>
        {icon}
        <span className="italic">
          {quote.kind === "deleted" ? "Mensagem apagada" : "Mensagem indisponível"}
        </span>
      </p>
    );
  }

  const { post } = quote;
  const author = people.get(post.authorId);
  const name = author?.name ?? "…";
  const content = (
    <>
      {icon}
      <UserAvatar
        userId={post.authorId}
        name={name}
        avatarPath={author?.avatarPath}
        avatarUrl={author?.avatarUrl}
        size="xs"
        className="shrink-0"
      />
      <span className="text-foreground shrink-0 font-medium">{name}</span>
      <span className="line-clamp-1 min-w-0 break-all">{post.body || "Imagem"}</span>
    </>
  );

  if (!onJumpTo) return <p className={row}>{content}</p>;

  return (
    <button
      type="button"
      onClick={() => onJumpTo(post.id)}
      title="Ir para a mensagem"
      className={cn(
        row,
        "max-w-full rounded-lg text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring mouse:hover:text-foreground"
      )}
    >
      {content}
    </button>
  );
}
