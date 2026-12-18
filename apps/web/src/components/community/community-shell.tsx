"use client";

import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  Film,
  Lock,
  Megaphone,
  Menu,
  MessagesSquare,
  Settings,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  CommunityContext,
  type CommunityContextValue,
} from "@/components/community/community-context";
import { NextEventCard } from "@/components/community/next-event-card";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { useAuth } from "@/components/providers/auth-provider";
import { useLoginRedirect } from "@/hooks/use-login-redirect";
import { useNow } from "@/hooks/use-now";
import { formatUnread } from "@/lib/community/format";
import { subscribeToCommunityPosts } from "@/lib/community/realtime";
import { nextEventHighlight, type EventHighlight } from "@/lib/member-events/highlight";
import { communityPath } from "@vippin/core/domain/community";
import { memberJobsPath } from "@vippin/core/domain/job-board";
import { memberAreaPublicPath } from "@vippin/core/domain/member-area";
import { memberAgendaPath } from "@vippin/core/domain/member-event";
import { memberRecordingsListPath } from "@/lib/recordings/format";
import type { CommunityChannel, CommunityPerson } from "@vippin/core/models/community";
import type { MemberEvent } from "@vippin/core/models/member-event";
import {
  communityRepository,
  memberEventRepository,
} from "@vippin/supabase/factories/repository-factory";
import { Button } from "@vippin/ui/button";
import { LayoutBackground } from "@vippin/ui/layout-background";
import { cn } from "@vippin/ui/lib/utils";
import { ScreenLoading } from "@vippin/ui/screen-loading";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@vippin/ui/sheet";

interface CommunityShellProps {
  areaId: string;
  areaName: string;
  creatorId: string;
  creatorSlug: string;
  creatorName: string;
  /** Página "Vagas" ligada pelo admin nesta área. */
  jobsEnabled?: boolean;
  children: ReactNode;
}

/**
 * Casca da área do membro: agenda + lista de canais (gaveta no celular) com
 * não lidas, cache de perfis e o canal Realtime da área. A página do canal ou
 * da agenda entra como `children` e lê tudo pelo `CommunityContext`.
 */
export function CommunityShell({
  areaId,
  areaName,
  creatorId,
  creatorSlug,
  creatorName,
  jobsEnabled = false,
  children,
}: CommunityShellProps) {
  const router = useRouter();
  const redirectToLogin = useLoginRedirect();
  const { user, loading } = useAuth();
  const params = useParams<{ channel?: string }>();
  const channelName = params.channel ? decodeURIComponent(params.channel) : undefined;
  const pathname = usePathname();
  const inAgenda = pathname.startsWith(memberAgendaPath(creatorSlug));
  const inRecordings = pathname.startsWith(memberRecordingsListPath(creatorSlug));
  const inJobs = jobsEnabled && pathname.startsWith(memberJobsPath(creatorSlug));
  // Agenda, gravações e vagas não são canal: sem redirecionar para o primeiro canal.
  const outsideChannels = inAgenda || inRecordings || inJobs;

  const [channels, setChannels] = useState<CommunityChannel[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [mutedUntil, setMutedUntil] = useState<Date | undefined>(undefined);
  const [people, setPeople] = useState<Map<string, CommunityPerson>>(() => new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<MemberEvent[]>([]);
  const now = useNow(30_000);

  const userId = user?.id;
  const isOwner = userId === creatorId;
  const activeChannelRef = useRef<string | null>(null);
  const requestedPeople = useRef(new Set<string>());

  useEffect(() => {
    if (loading) return;
    if (!user) redirectToLogin();
  }, [loading, user, redirectToLogin]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const [list, counts, muted] = await Promise.all([
          communityRepository.listChannels(areaId),
          communityRepository.getUnreadCounts(areaId).catch(() => ({})),
          userId === creatorId
            ? Promise.resolve(undefined)
            : communityRepository.getMyMutedUntil(areaId, userId).catch(() => undefined),
        ]);
        if (cancelled) return;
        setChannels(list);
        setUnread(counts);
        setMutedUntil(muted);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Não foi possível abrir a comunidade.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [areaId, creatorId, userId]);

  // Próximo evento da lateral: se falhar, o cartão só some.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    memberEventRepository
      .listUpcoming(areaId)
      .then((list) => {
        if (!cancelled) setUpcomingEvents(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [areaId, userId]);

  const ensurePeople = useCallback(
    (ids: string[]) => {
      const missing = [...new Set(ids)].filter((id) => !requestedPeople.current.has(id));
      if (missing.length === 0) return;
      missing.forEach((id) => requestedPeople.current.add(id));
      // A rota aceita até 100 ids por chamada.
      for (let start = 0; start < missing.length; start += 100) {
        const chunk = missing.slice(start, start + 100);
        void communityRepository
          .getPeople(areaId, chunk)
          .then((found) => {
            setPeople((current) => {
              const next = new Map(current);
              found.forEach((person) => next.set(person.id, person));
              return next;
            });
          })
          .catch(() => {
            chunk.forEach((id) => requestedPeople.current.delete(id));
          });
      }
    },
    [areaId],
  );

  const rememberPeople = useCallback((found: CommunityPerson[]) => {
    if (found.length === 0) return;
    setPeople((current) => {
      if (found.every((person) => current.has(person.id))) return current;
      const next = new Map(current);
      found.forEach((person) => {
        next.set(person.id, person);
        requestedPeople.current.add(person.id);
      });
      return next;
    });
  }, []);

  const setActiveChannelId = useCallback((channelId: string | null) => {
    activeChannelRef.current = channelId;
    if (channelId) {
      setUnread((current) => (current[channelId] ? { ...current, [channelId]: 0 } : current));
    }
  }, []);

  // Não lidas ao vivo: post novo (não meu) em outro canal.
  useEffect(() => {
    if (!userId) return;
    return subscribeToCommunityPosts(areaId, ({ kind, post }) => {
      if (kind !== "insert" || post.authorId === userId) return;
      if (post.channelId === activeChannelRef.current) return;
      setUnread((current) => ({
        ...current,
        [post.channelId]: Math.min((current[post.channelId] ?? 0) + 1, 100),
      }));
    });
  }, [areaId, userId]);

  // Sem canal na URL (ou canal que não existe/sumiu): vai para o primeiro.
  const activeChannel = channels?.find((channel) => channel.name === channelName);
  useEffect(() => {
    if (outsideChannels || !channels || channels.length === 0 || activeChannel) return;
    router.replace(communityPath(creatorSlug, channels[0]!.name));
  }, [outsideChannels, channels, activeChannel, creatorSlug, router]);

  const value = useMemo<CommunityContextValue | null>(
    () =>
      userId && channels
        ? {
            areaId,
            areaName,
            creatorId,
            creatorName,
            creatorSlug,
            userId,
            isOwner,
            mutedUntil,
            channels,
            people,
            ensurePeople,
            rememberPeople,
            setActiveChannelId,
          }
        : null,
    [
      areaId,
      areaName,
      creatorId,
      creatorName,
      creatorSlug,
      userId,
      isOwner,
      mutedUntil,
      channels,
      people,
      ensurePeople,
      rememberPeople,
      setActiveChannelId,
    ],
  );

  if (loadError) {
    return (
      <LayoutBackground element="main" className="flex min-h-svh items-center justify-center p-6">
        <p className="text-destructive" role="alert">
          {loadError}
        </p>
      </LayoutBackground>
    );
  }

  if (loading || !user || !value) return <ScreenLoading />;

  // Sem canal visível = não participa (o dono ainda abre a agenda, gravações e vagas).
  if (channels!.length === 0 && !(isOwner && outsideChannels)) {
    return (
      <LayoutBackground element="main" className="flex min-h-svh items-center justify-center p-6">
        <div className="flex max-w-md flex-col items-start gap-5">
          <span className="bg-secondary text-secondary-foreground flex size-14 items-center justify-center rounded-2xl">
            <Lock className="size-6" aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold">Só para membros</h1>
            <p className="text-muted-foreground text-lg">
              {isOwner
                ? "Sua área ainda não tem canais. Crie o primeiro no painel."
                : `A comunidade de ${creatorName} é só para quem participa da área de membros.`}
            </p>
          </div>
          <Button asChild>
            <Link href={isOwner ? "/painel/membros" : memberAreaPublicPath(creatorSlug)}>
              {isOwner ? "Ir para o painel" : "Ver os planos"}
            </Link>
          </Button>
        </div>
      </LayoutBackground>
    );
  }

  const backHref = isOwner ? "/painel/membros" : "/my-memberships";

  const channelList = (
    <ChannelList
      highlight={nextEventHighlight(upcomingEvents, now)}
      now={now}
      channels={channels!}
      activeId={outsideChannels ? undefined : activeChannel?.id}
      agendaActive={inAgenda}
      recordingsActive={inRecordings}
      jobsActive={inJobs}
      jobsEnabled={jobsEnabled}
      unread={unread}
      creatorSlug={creatorSlug}
      isOwner={isOwner}
      onNavigate={() => setMenuOpen(false)}
    />
  );

  return (
    <CommunityContext.Provider value={value}>
      <LayoutBackground element="main" className="flex h-svh flex-col overflow-hidden">
        <header className="bg-background/95 flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
          <Button
            variant="ghost"
            size="icon"
            className="size-10 lg:hidden"
            aria-label="Abrir canais"
            onClick={() => setMenuOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="hidden size-10 lg:inline-flex"
            aria-label={isOwner ? "Voltar para o painel" : "Voltar para Minhas áreas"}
          >
            <Link href={backHref}>
              <ArrowLeft className="size-5" />
            </Link>
          </Button>
          <div className="flex min-w-0 flex-1 flex-col items-start">
            <AreaMenu
              areaName={areaName}
              creatorSlug={creatorSlug}
              isOwner={isOwner}
              className="max-w-full"
            />
            <span className="text-muted-foreground truncate text-xs lg:hidden">
              {inRecordings
                ? "Gravações"
                : inAgenda
                  ? "Agenda"
                  : inJobs
                    ? "Vagas"
                    : activeChannel
                      ? `#${activeChannel.name}`
                      : creatorName}
            </span>
            <span className="text-muted-foreground hidden truncate text-xs lg:block">
              {creatorName}
            </span>
          </div>
          {isOwner && (
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="size-10"
              aria-label="Gerenciar canais"
            >
              <Link href="/painel/membros#canais">
                <Settings className="size-5" />
              </Link>
            </Button>
          )}
          <NotificationBell />
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-border lg:flex">
            {channelList}
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        </div>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="lg:hidden">
            <div className="flex flex-col gap-1 border-b border-border px-5 py-4 pr-14">
              <SheetTitle className="truncate">{areaName}</SheetTitle>
              <SheetDescription>{creatorName}</SheetDescription>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{channelList}</div>
            <div className="flex flex-col gap-0.5 border-t border-border p-3">
              {areaLinks(creatorSlug, isOwner).map((link) => (
                <Button key={link.href} asChild variant="ghost" className="w-full justify-start">
                  <Link href={link.href} onClick={() => setMenuOpen(false)}>
                    {link.label}
                  </Link>
                </Button>
              ))}
            </div>
          </SheetContent>
        </Sheet>
      </LayoutBackground>
    </CommunityContext.Provider>
  );
}

function areaLinks(creatorSlug: string, isOwner: boolean) {
  return [
    { href: memberAreaPublicPath(creatorSlug), label: "Página da área" },
    ...(isOwner ? [] : [{ href: "/my-memberships", label: "Gerenciar assinatura" }]),
    { href: `/@${creatorSlug}`, label: "Perfil do criador" },
  ];
}

/** Nome da área como gatilho do menu com os atalhos da área. */
function AreaMenu({
  areaName,
  creatorSlug,
  isOwner,
  className,
}: {
  areaName: string;
  creatorSlug: string;
  isOwner: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          "mouse:hover:bg-muted focus-visible:ring-ring/30 -ml-1 flex items-center gap-1 rounded-lg px-1 text-left font-semibold outline-none transition-colors focus-visible:ring-4",
          className,
        )}
      >
        <span className="truncate">{areaName}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-56 flex-col gap-0.5">
        {areaLinks(creatorSlug, isOwner).map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={() => setOpen(false)}
            className="mouse:hover:bg-muted focus-visible:bg-muted rounded-xl px-3 py-2 text-sm outline-none transition-colors"
          >
            {link.label}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  );
}

interface ChannelListProps {
  highlight: EventHighlight;
  now: Date;
  channels: CommunityChannel[];
  activeId?: string;
  agendaActive: boolean;
  recordingsActive: boolean;
  jobsActive: boolean;
  jobsEnabled: boolean;
  unread: Record<string, number>;
  creatorSlug: string;
  isOwner: boolean;
  onNavigate: () => void;
}

function ChannelList({
  highlight,
  now,
  channels,
  activeId,
  agendaActive,
  recordingsActive,
  jobsActive,
  jobsEnabled,
  unread,
  creatorSlug,
  isOwner,
  onNavigate,
}: ChannelListProps) {
  return (
    <nav aria-label="Área de membros" className="flex flex-col gap-0.5 p-3">
      <NextEventCard
        highlight={highlight}
        creatorSlug={creatorSlug}
        now={now}
        onNavigate={onNavigate}
      />
      {highlight && <div className="h-2" aria-hidden />}
      <Link
        href={memberAgendaPath(creatorSlug)}
        onClick={onNavigate}
        aria-current={agendaActive ? "page" : undefined}
        className={cn(
          "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
          agendaActive
            ? "bg-secondary text-secondary-foreground font-semibold"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        <CalendarDays className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Agenda</span>
      </Link>
      <Link
        href={memberRecordingsListPath(creatorSlug)}
        onClick={onNavigate}
        aria-current={recordingsActive ? "page" : undefined}
        className={cn(
          "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
          recordingsActive
            ? "bg-secondary text-secondary-foreground font-semibold"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        <Film className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Gravações</span>
      </Link>
      {jobsEnabled && (
        <Link
          href={memberJobsPath(creatorSlug)}
          onClick={onNavigate}
          aria-current={jobsActive ? "page" : undefined}
          className={cn(
            "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
            jobsActive
              ? "bg-secondary text-secondary-foreground font-semibold"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          )}
        >
          <BriefcaseBusiness className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">Vagas</span>
        </Link>
      )}
      <p className="text-muted-foreground px-3 pt-4 pb-2 text-sm font-medium">Canais</p>
      {channels.map((channel) => {
        const active = channel.id === activeId;
        const count = active ? 0 : (unread[channel.id] ?? 0);
        const Icon = channel.postPolicy === "creator_only" ? Megaphone : MessagesSquare;
        return (
          <Link
            key={channel.id}
            href={communityPath(creatorSlug, channel.name)}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
              active
                ? "bg-secondary text-secondary-foreground font-semibold"
                : count > 0
                  ? "text-foreground font-semibold hover:bg-accent"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{channel.name}</span>
            {isOwner && channel.planIds && (
              <Lock className="size-3.5 shrink-0 opacity-70" aria-label="Só alguns planos" />
            )}
            {count > 0 && (
              <span className="bg-primary text-primary-foreground rounded-full px-2 py-0.5 text-xs font-semibold">
                {formatUnread(count)}
                <span className="sr-only"> não lidas</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
