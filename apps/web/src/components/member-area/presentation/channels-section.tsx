import { Megaphone, MessagesSquare } from "lucide-react";

import type { MemberAreaPreview } from "@/lib/member-area/preview";
import { Section } from "@vippin/ui/page-shell";

import { PlanRestriction } from "./plan-restriction";

/** Canais da área, na ordem do painel: só nome e descrição, nunca mensagens. */
export function ChannelsSection({ channels }: { channels: MemberAreaPreview["channels"] }) {
  if (channels.length === 0) return null;

  return (
    <Section title="O que tem lá dentro">
      <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
        {channels.map((channel, index) => {
          const Icon = channel.postPolicy === "creator_only" ? Megaphone : MessagesSquare;
          return (
            <li key={`${channel.name}-${index}`} className="flex items-start gap-4">
              <span className="bg-secondary text-secondary-foreground flex size-10 shrink-0 items-center justify-center rounded-2xl">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <h3 className="font-semibold break-words">{channel.name}</h3>
                {channel.description && (
                  <p className="text-muted-foreground max-w-[60ch] break-words">{channel.description}</p>
                )}
                <PlanRestriction planNames={channel.planNames} className="mt-1" />
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
