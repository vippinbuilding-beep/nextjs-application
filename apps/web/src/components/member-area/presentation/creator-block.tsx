import Link from "next/link";

import { UserAvatar } from "@/components/ui/user-avatar";

interface CreatorBlockProps {
  creatorId: string;
  name: string;
  slug: string;
  avatarPath?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
}

/** Quem está por trás da área: foto, nome, @, bio e link para o perfil. */
export function CreatorBlock({ creatorId, name, slug, avatarPath, avatarUrl, bio }: CreatorBlockProps) {
  const profileHref = `/@${slug}`;
  const text = bio?.trim();

  return (
    <div className="flex max-w-2xl items-start gap-4">
      <Link href={profileHref} aria-label={`Perfil de ${name}`} className="shrink-0 rounded-full">
        <UserAvatar userId={creatorId} name={name} avatarPath={avatarPath} avatarUrl={avatarUrl} size="lg" />
      </Link>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-semibold">{name}</p>
        <p className="text-muted-foreground text-sm">@{slug}</p>
        {text && (
          <p className="text-muted-foreground mt-1 line-clamp-3 whitespace-pre-line break-words">{text}</p>
        )}
        <Link href={profileHref} className="text-link mt-1 w-fit text-sm font-medium hover:underline">
          Ver perfil
        </Link>
      </div>
    </div>
  );
}
