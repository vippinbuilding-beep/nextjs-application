import { getMemberEventPhase } from "@vippin/core/domain/member-event";
import type { Recording } from "@vippin/core/models/recording";
import type {
  BuildHomeShowcase,
  HomeHeroSlide,
  HomeShelf,
  HomeVideoItem,
} from "@/lib/member-area/home-showcase-contract";
import { safeProgressPercent, selectContinueWatching } from "@/lib/recordings/progress";

const HERO_LIMIT = 5;
const SHELF_LIMIT = 12;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const buildHomeShowcase: BuildHomeShowcase = ({ recordings, progressList, events, now }) => {
  const videos = recordings
    .filter(recording => recording.published)
    .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
  const progressById = new Map(progressList.map(item => [item.recordingId, item]));
  const percent = (recording: Recording) =>
    safeProgressPercent(progressById.get(recording.id), recording.durationSeconds);

  function videoItem(recording: Recording): HomeVideoItem {
    const age = recording.publishedAt ? now.getTime() - recording.publishedAt.getTime() : Infinity;
    return { recording, progressPercent: percent(recording), isNew: age >= 0 && age <= WEEK_MS };
  }

  const activeEvents = events.flatMap(event => {
    const phase = getMemberEventPhase(event, now);
    if (phase === "ended" || phase === "cancelled") return [];
    return [{ event, live: phase === "open" || phase === "live" }];
  }).sort((a, b) => a.event.startsAt.getTime() - b.event.startsAt.getTime());

  const hero: HomeHeroSlide[] = [];
  const live = activeEvents.find(item => item.live);
  const next = activeEvents.find(item => !item.live);
  if (live) hero.push({ kind: "event", ...live });
  for (const recording of videos.slice(0, HERO_LIMIT - hero.length)) {
    hero.push({ kind: "video", recording, progressPercent: percent(recording) });
  }
  if (!videos.length && next) hero.push({ kind: "event", ...next });

  const shelves: HomeShelf[] = [];
  if (activeEvents.length) {
    shelves.push({ id: "events", title: "Próximos encontros", items: activeEvents.slice(0, SHELF_LIMIT) });
  }
  if (videos.length) {
    shelves.push({
      id: "recent", title: "Últimos encontros", items: videos.slice(0, SHELF_LIMIT).map(videoItem),
    });
  }
  const watching = selectContinueWatching(videos, progressList, SHELF_LIMIT);
  if (watching.length) {
    shelves.push({ id: "continue", title: "Continue assistindo", items: watching.map(videoItem) });
  }
  const rated = videos.filter(recording => recording.ratingCount >= 1);
  if (rated.length >= 3) {
    rated.sort((a, b) => (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0));
    shelves.push({
      id: "top-rated", title: "Mais bem avaliados", items: rated.slice(0, SHELF_LIMIT).map(videoItem),
    });
  }
  return { hero, shelves };
};
