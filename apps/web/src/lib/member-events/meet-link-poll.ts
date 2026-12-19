/** How often a live without a call link asks again. */
export const MEET_LINK_RETRY_MS = 15_000;

/**
 * Asks for the call link now and, while there is none (the creator may paste
 * it after the join window opened), again every 15 s. Stops at the first link
 * or when `stop` is called.
 */
export function pollMeetLink(
  load: () => Promise<{ url: string | null }>,
  onUrl: (url: string) => void,
  retryMs = MEET_LINK_RETRY_MS
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = () => {
    void load()
      .then((link) => link.url, () => null)
      .then((url) => {
        if (stopped) return;
        if (url) onUrl(url);
        else timer = setTimeout(attempt, retryMs);
      });
  };
  attempt();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
