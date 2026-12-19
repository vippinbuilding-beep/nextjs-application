"use client";

import {
  ChevronDown,
  Hash,
  Lock,
  Menu,
  Settings,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  CommunityContext,
  type CommunityContextValue,
} from "@/components/community/community-context";
import { NextEventCard } from "@/components/community/next-event-card";
import { LiveJoinLink } from "@/components/member-events/live-join-link";
import { nextEventHighlight } from "@/lib/member-events/highlight";
import { AreaRail, useAreaLinks } from "@/components/community/shell/area-rail";
import { OnlineMembersCard } from "@/components/community/shell/online-members-card";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { useAuth } from "@/components/providers/auth-provider";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getMemberAreaCoverUrl } from "@/lib/supabase/storage";
import { useLoginRedirect } from "@/hooks/use-login-redirect";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNow } from "@/hooks/use-now";
import { formatUnread } from "@/lib/community/format";
import { subscribeToAreaPresence } from "@/lib/community/presence";
import {
  channelActivity,
  missingPresenceVideoIds,
  resolvePresence,
  type PresenceActivity,
  type PresenceEntry,
} from "@vippin/core/domain/community-presence";
import { subscribeToCommunityPosts } from "@/lib/community/realtime";
import { isMemberFocusRoute } from "@/lib/member-area/look";
import { communityPath, memberDirectoryPath } from "@vippin/core/domain/community";
import { memberJobsPath } from "@vippin/core/domain/job-board";
import { memberAreaPublicPath } from "@vippin/core/domain/member-area";
import { memberAgendaPath } from "@vippin/core/domain/member-event";
import { memberRecordingsListPath } from "@/lib/recordings/format";
import type {
  CommunityChannel,
  CommunityPerson,
} from "@vippin/core/models/community";
import type { MemberEvent } from "@vippin/core/models/member-event";
import {
  communityRepository,
  memberEventRepository,
  recordingRepository,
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
  /** Area cover, shown as the banner at the top of the sidebar (Discord style). */
  areaCoverPath?: string;
  creatorAvatarPath?: string;
  creatorAvatarUrl?: string;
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
  areaCoverPath,
  creatorAvatarPath,
  creatorAvatarUrl,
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
  const inPeople = pathname.startsWith(memberDirectoryPath(creatorSlug));
  const inRecordings = pathname.startsWith(memberRecordingsListPath(creatorSlug));
  const inJobs = jobsEnabled && pathname.startsWith(memberJobsPath(creatorSlug));
  // Agenda, gravações e vagas não são canal: sem redirecionar para o primeiro canal.
  const outsideChannels = inAgenda || inPeople || inRecordings || inJobs;

  const [channels, setChannels] = useState<CommunityChannel[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [hasChannelCounts, setHasChannelCounts] = useState(false);
  const [mutedUntil, setMutedUntil] = useState<Date | undefined>(undefined);
  const [people, setPeople] = useState<Map<string, CommunityPerson>>(() => new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<MemberEvent[] | null>(null);
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [presenceEntries, setPresenceEntries] = useState<PresenceEntry[]>([]);
  const [presenceActivity, setPresenceActivity] = useState<PresenceActivity | undefined>(undefined);
  const desktop = useMediaQuery("(min-width: 64rem)");
  useEffect(() => {
    if (desktop) setMenuOpen(false);
  }, [desktop]);

  const now = useNow(30_000);

  const userId = user?.id;
  const focus = isMemberFocusRoute(pathname, creatorSlug);
  const links = useAreaLinks(focus ? undefined : userId);

  useEffect(() => {
    const classes = document.documentElement.classList;
    const added = ["dark", "member-area"].filter((name) => !classes.contains(name));
    classes.add(...added);
    return () => classes.remove(...added);
  }, []);

  const isOwner = userId === creatorId;
  const activeChannelRef = useRef<string | null>(null);
  const requestedPeople = useRef(new Set<string>());
  const presenceHandleRef = useRef<{
    unsubscribe: () => void;
    updateActivity: (activity: PresenceActivity | undefined) => void;
  } | null>(null);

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
          communityRepository.getUnreadCounts(areaId).catch(() => null),
          userId === creatorId
            ? Promise.resolve(undefined)
            : communityRepository.getMyMutedUntil(areaId, userId).catch(() => undefined),
        ]);
        if (cancelled) return;
        setChannels(list);
        setHasChannelCounts(counts !== null);
        setUnread(counts ?? {});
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

  // Total de membros na coluna esquerda: se falhar, o contador só não aparece.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setMemberCount(null);
    communityRepository
      .listMembers(areaId, 0, "")
      .then((page) => {
        if (!cancelled) setMemberCount(page.total);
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

  const hasAreaAccess =
    channels !== null && (channels.length > 0 || (isOwner && outsideChannels));

  const routeActivity = useMemo<PresenceActivity | undefined>(() => {
    if (presenceActivity) return presenceActivity;
    if (inRecordings) return { kind: "home" };
    if (inAgenda) return { kind: "agenda" };
    if (inPeople) return { kind: "people" };
    if (inJobs) return { kind: "jobs" };
    if (activeChannel) return channelActivity(activeChannel);
    return undefined;
  }, [presenceActivity, inRecordings, inAgenda, inPeople, inJobs, activeChannel]);

  const routeActivityRef = useRef<PresenceActivity | undefined>(routeActivity);
  routeActivityRef.current = routeActivity;

  // "Online agora" (confirmed by the database): stays active even on focus routes (video page), only hidden visually.
  useEffect(() => {
    if (!userId || !hasAreaAccess) return;
    try {
      const handle = subscribeToAreaPresence(
        areaId,
        routeActivityRef.current,
        setPresenceEntries
      );
      presenceHandleRef.current = handle;
      return () => {
        presenceHandleRef.current = null;
        setPresenceEntries([]);
        try {
          handle.unsubscribe();
        } catch {}
      };
    } catch {
      return undefined;
    }
  }, [areaId, userId, hasAreaAccess]);

  // Who is online comes from the server: non-participants never get a profile.
  useEffect(() => {
    if (presenceEntries.length) ensurePeople(presenceEntries.map((entry) => entry.userId));
  }, [presenceEntries, ensurePeople]);

  // Titles of published videos only: an unknown or draft id reads "vendo um vídeo".
  // Loaded once, so made-up ids cannot make every viewer fetch again.
  const [videoTitles, setVideoTitles] = useState<Map<string, string>>(() => new Map());
  const videoTitlesRequested = useRef(false);
  useEffect(() => {
    if (videoTitlesRequested.current) return;
    if (missingPresenceVideoIds(presenceEntries, videoTitles).length === 0) return;
    videoTitlesRequested.current = true;
    void recordingRepository
      .listPublishedByArea(areaId)
      .then((videos) => {
        setVideoTitles(new Map(videos.map((video) => [video.id, video.title])));
      })
      .catch(() => {
        videoTitlesRequested.current = false;
      });
  }, [areaId, presenceEntries, videoTitles]);

  const onlineMembers = useMemo(
    () =>
      resolvePresence(
        presenceEntries,
        people,
        new Set((channels ?? []).map((channel) => channel.name)),
        videoTitles
      ),
    [presenceEntries, people, channels, videoTitles]
  );

  useEffect(() => {
    try {
      presenceHandleRef.current?.updateActivity(routeActivity);
    } catch {}
  }, [routeActivity]);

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
            setPresenceActivity,
            upcomingEvents,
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
      setPresenceActivity,
      upcomingEvents,
    ],
  );

  if (loadError) {
    return (
      <LayoutBackground element="main" className="dark member-area text-foreground flex min-h-svh items-center justify-center p-6">
        <p className="text-destructive" role="alert">
          {loadError}
        </p>
      </LayoutBackground>
    );
  }

  if (loading || !user || !value) {
    return (
      <div className="dark member-area text-foreground">
        <ScreenLoading />
      </div>
    );
  }

  // Sem canal visível = não participa (o dono ainda abre a agenda, gravações e vagas).
  if (value.channels.length === 0 && !(isOwner && outsideChannels)) {
    return (
      <LayoutBackground element="main" className="dark member-area text-foreground flex min-h-svh items-center justify-center p-6">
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

  if (focus) {
    return (
      <CommunityContext.Provider value={value}>
        <LayoutBackground element="main" className="dark member-area text-foreground">
          {children}
        </LayoutBackground>
      </CommunityContext.Provider>
    );
  }

  const closeMenu = () => setMenuOpen(false);
  const name = user.consumerName || user.creatorName || user.displayName || user.name || "";
  const firstChannel = value.channels[0];
  const tabs = [
    { label: "Início", href: memberRecordingsListPath(creatorSlug), active: inRecordings },
    { label: "Comunidade", href: communityPath(creatorSlug, firstChannel?.name), active: !outsideChannels },
    { label: "Agenda", href: memberAgendaPath(creatorSlug), active: inAgenda },
    { label: "Membros", href: memberDirectoryPath(creatorSlug), active: inPeople },
    ...(jobsEnabled ? [{ label: "Vagas", href: memberJobsPath(creatorSlug), active: inJobs }] : []),
  ];
  const rail = (
    <AreaRail
      current={{
        id: areaId,
        name: areaName,
        slug: creatorSlug,
        unread: Object.values(unread).some((count) => count > 0) ||
          (!hasChannelCounts && links.some((area) => area.id === areaId && area.unread)),
      }}
      links={links}
      onNavigate={closeMenu}
    />
  );
  const highlight = upcomingEvents ? nextEventHighlight(upcomingEvents, now) : null;
  const liveNow = highlight?.live ? highlight.event : null;
  const events = upcomingEvents && (
    <NextEventCard
      events={upcomingEvents}
      creatorSlug={creatorSlug}
      creatorName={creatorName}
      now={now}
      onNavigate={closeMenu}
    />
  );
  const sidebar = (
    <>
      <AreaBanner
        areaId={areaId}
        areaName={areaName}
        coverPath={areaCoverPath}
        creatorId={creatorId}
        creatorName={creatorName}
        creatorAvatarPath={creatorAvatarPath}
        creatorAvatarUrl={creatorAvatarUrl}
        creatorSlug={creatorSlug}
        isOwner={isOwner}
      />
      <div className="border-border flex items-center gap-1 border-b px-5 pt-2 pb-4">
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground truncate text-sm">{creatorName}</p>
          {memberCount !== null && (
            <Link
              href={memberDirectoryPath(creatorSlug)}
              onClick={closeMenu}
              className="text-muted-foreground hover:text-foreground mt-0.5 inline-block rounded text-xs tabular-nums outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30"
            >
              {memberCount === 1 ? "1 membro" : `${memberCount} membros`}
            </Link>
          )}
        </div>
        {isOwner && (
          <Button asChild variant="ghost" size="icon" className="size-10" aria-label="Gerenciar canais">
            <Link href="/painel/membros#canais" onClick={closeMenu}>
              <Settings className="size-5" />
            </Link>
          </Button>
        )}
      </div>
      {events && <div className="px-4 pt-4 xl:hidden">{events}</div>}
      <ChannelList
        channels={value.channels}
        activeId={outsideChannels ? undefined : activeChannel?.id}
        unread={unread}
        creatorSlug={creatorSlug}
        isOwner={isOwner}
        onNavigate={closeMenu}
      />
    </>
  );

  return (
    <CommunityContext.Provider value={value}>
      <LayoutBackground element="main" className="dark member-area text-foreground flex h-svh flex-col overflow-hidden lg:flex-row">
        <div className="hidden lg:flex">{rail}</div>
        <aside className="bg-sidebar hidden w-60 shrink-0 overflow-y-auto lg:block">
          {sidebar}
        </aside>
        <header className="flex h-14 shrink-0 items-center gap-2 px-3 lg:absolute lg:top-5 lg:right-5 lg:z-10 lg:h-10 lg:px-0 xl:w-[260px]">
          <Button variant="ghost" size="icon" className="size-10 lg:hidden"
            aria-label="Abrir menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <Menu className="size-5" />
          </Button>
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold text-balance lg:hidden">{areaName}</span>
          <div className="hidden min-w-0 flex-1 items-center gap-3 xl:flex">
            <UserAvatar userId={user.id} name={name} avatarPath={user.avatarPath} avatarUrl={user.avatarUrl} />
            <span className="truncate text-sm font-semibold">
              {name.trim() ? `Oi, ${name.trim().split(/\s+/)[0]}` : "Oi!"}
            </span>
          </div>
          <NotificationBell className="bg-card size-10" />
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {liveNow && (
            // Below lg the events card lives in the drawer: a live must not hide there.
            <div className="bg-card mx-3 flex shrink-0 items-center gap-3 rounded-2xl p-3 lg:hidden">
              <span className="bg-member-live size-2 shrink-0 rounded-full" aria-hidden />
              <p className="min-w-0 flex-1 truncate text-sm font-medium">
                Ao vivo: {liveNow.title}
              </p>
              <LiveJoinLink event={liveNow} creatorSlug={creatorSlug} className="shrink-0" />
            </div>
          )}
          <nav aria-label="Área de membros" className="shrink-0 overflow-x-auto px-3 py-3 lg:px-16 lg:py-4 xl:px-6">
            <div className="bg-card mx-auto flex w-max gap-1 rounded-full p-1">
              {tabs.map(({ label, href, active }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 items-center rounded-full px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
                    active ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {label}
                </Link>
              ))}
            </div>
          </nav>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
        </div>
        <aside className="bg-sidebar hidden w-[300px] shrink-0 pt-20 xl:flex xl:flex-col">
          <div className="flex flex-col gap-6 overflow-y-auto px-5 pb-5">
            {events}
            <OnlineMembersCard members={onlineMembers} />
          </div>
        </aside>
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="bg-sidebar lg:hidden [&>[data-slot=sheet-close]]:size-10">
            <SheetTitle className="sr-only">{areaName}</SheetTitle>
            <SheetDescription className="sr-only">{creatorName}</SheetDescription>
            <div className="bg-background shrink-0 pr-14">{rail}</div>
            <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
          </SheetContent>
        </Sheet>
      </LayoutBackground>
    </CommunityContext.Provider>
  );
}

function areaLinks(creatorSlug: string, isOwner: boolean) {
  return [
    ...(isOwner ? [{ href: "/painel/membros", label: "Voltar para o painel" }] : []),
    { href: memberAreaPublicPath(creatorSlug), label: "Página da área" },
    ...(isOwner ? [] : [{ href: "/my-memberships", label: "Gerenciar assinatura" }]),
    { href: `/@${creatorSlug}`, label: "Perfil do criador" },
  ];
}

/**
 * Top of the sidebar, like a Discord server header: the area cover as a banner
 * with the creator's photo and the area name over a dark fade. Without a cover,
 * the same row sits on the sidebar background.
 */
function AreaBanner({
  areaId,
  areaName,
  coverPath,
  creatorId,
  creatorName,
  creatorAvatarPath,
  creatorAvatarUrl,
  creatorSlug,
  isOwner,
}: {
  areaId: string;
  areaName: string;
  coverPath?: string;
  creatorId: string;
  creatorName: string;
  creatorAvatarPath?: string;
  creatorAvatarUrl?: string;
  creatorSlug: string;
  isOwner: boolean;
}) {
  const header = (
    <div className="flex items-start gap-2">
      <UserAvatar
        userId={creatorId}
        name={creatorName}
        avatarPath={creatorAvatarPath}
        avatarUrl={creatorAvatarUrl}
        size="xs"
        className="mt-1 shrink-0"
      />
      <AreaMenu areaName={areaName} creatorSlug={creatorSlug} isOwner={isOwner} className="min-w-0 flex-1" />
    </div>
  );
  if (!coverPath) return <div className="px-4 pt-4">{header}</div>;
  return (
    <div className="relative aspect-video w-full overflow-hidden">
      <Image
        src={getMemberAreaCoverUrl(areaId, coverPath)}
        alt=""
        fill
        sizes="240px"
        className="object-cover"
      />
      <div aria-hidden className="absolute inset-x-0 top-0 h-2/3 bg-gradient-to-b from-black/75 to-transparent" />
      <div className="relative px-3 pt-2.5 text-white">{header}</div>
    </div>
  );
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
          "mouse:hover:bg-white/10 focus-visible:ring-ring/30 flex min-h-9 items-start gap-1 rounded-lg px-1 py-1.5 text-left text-[15px] font-semibold outline-none transition-colors focus-visible:ring-4",
          className,
        )}
      >
        <span className="line-clamp-2 min-w-0 leading-tight text-pretty">{areaName}</span>
        <ChevronDown className="mt-px size-4 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-56 flex-col gap-0.5">
        {areaLinks(creatorSlug, isOwner).map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={() => setOpen(false)}
            className="mouse:hover:bg-muted focus-visible:bg-muted flex min-h-10 items-center focus-visible:ring-4 focus-visible:ring-ring/30 rounded-xl px-3 py-2 text-sm outline-none transition-colors"
          >
            {link.label}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  );
}

interface ChannelListProps {
  channels: CommunityChannel[];
  activeId?: string;
  unread: Record<string, number>;
  creatorSlug: string;
  isOwner: boolean;
  onNavigate: () => void;
}

function ChannelList({
  channels,
  activeId,
  unread,
  creatorSlug,
  isOwner,
  onNavigate,
}: ChannelListProps) {
  return (
    <nav aria-label="Canais" className="flex flex-col gap-1 p-3">
      <p className="text-muted-foreground px-3 pt-3 pb-2 text-sm font-medium">Comunidade</p>
      {channels.map((channel) => {
        const active = channel.id === activeId;
        const count = active ? 0 : (unread[channel.id] ?? 0);
        return (
          <Link
            key={channel.id}
            href={communityPath(creatorSlug, channel.name)}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/30",
              active
                ? "bg-accent text-foreground font-semibold"
                : count > 0
                  ? "text-foreground font-semibold hover:bg-accent"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <Hash className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{channel.name}</span>
            {isOwner && channel.planIds && (
              <Lock className="size-3.5 shrink-0 opacity-70" aria-label="Só alguns planos" />
            )}
            {count > 0 && (
              <span className="bg-member-live text-background rounded-full px-2 py-0.5 text-xs font-semibold">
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
