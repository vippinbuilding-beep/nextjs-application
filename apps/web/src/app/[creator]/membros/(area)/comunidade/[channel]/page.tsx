import { CommunityChannelView } from "@/components/community/community-channel-view";

interface ChannelPageProps {
  params: Promise<{ channel: string }>;
}

export default async function CommunityChannelPage({ params }: ChannelPageProps) {
  const { channel } = await params;
  return <CommunityChannelView channelName={decodeURIComponent(channel)} />;
}
