import type { AppNotification, NotificationType } from "@vippin/core/models/notification";

/**
 * Som tocado quando o criador vende (ou, para os donos, quando a plataforma
 * vende) com a Vippin aberta.
 * Troque o arquivo em `apps/web/public/sounds/sale.mp3` (ou este caminho).
 */
export const SALE_SOUND_SRC = "/sounds/sale.mp3";
const SALE_SOUND_VOLUME = 0.6;

/**
 * Notificações que significam "vendeu": para o criador, a venda dele; para os
 * donos da Vippin (`platform_sale`, ver `owner-sales.ts`), qualquer venda.
 */
const SALE_NOTIFICATION_TYPES = new Set<NotificationType>([
  "product_sale",
  "physical_sale",
  "ask_me_new_question",
  "platform_sale",
]);

/** Venda mais antiga que isso (ex.: reaparecendo ao voltar para a aba) não toca. */
const MAX_SALE_AGE_MS = 2 * 60 * 1000;
/** Várias vendas juntas tocam o som uma vez só. */
const MIN_INTERVAL_MS = 1500;
const CLAIM_PREFIX = "vippin:sale-sound:";

let audio: HTMLAudioElement | null = null;
let lastPlayedAt = 0;

export function isSaleNotification(notification: AppNotification): boolean {
  return SALE_NOTIFICATION_TYPES.has(notification.type);
}

function getAudio(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio(SALE_SOUND_SRC);
    audio.preload = "auto";
    audio.volume = SALE_SOUND_VOLUME;
  }
  return audio;
}

/** Garante que só uma aba toca o som da mesma venda. */
function claimInThisTab(id: string): boolean {
  try {
    const key = CLAIM_PREFIX + id;
    if (window.localStorage.getItem(key)) return false;
    window.localStorage.setItem(key, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

async function claimAcrossTabs(id: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(`${CLAIM_PREFIX}${id}`, () => claimInThisTab(id));
  }
  return claimInThisTab(id);
}

function pruneOldClaims(): void {
  try {
    const now = Date.now();
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(CLAIM_PREFIX)) continue;
      const at = Number(window.localStorage.getItem(key));
      if (!at || now - at > MAX_SALE_AGE_MS * 5) window.localStorage.removeItem(key);
    }
  } catch {
    // storage indisponível: nada a limpar
  }
}

/**
 * Toca o som de venda. Falhas (arquivo ausente, navegador bloqueando áudio
 * antes de uma interação na página) são ignoradas em silêncio.
 */
export async function playSaleSound(notification: AppNotification): Promise<void> {
  if (typeof window === "undefined" || !isSaleNotification(notification)) return;
  if (Date.now() - notification.createdAt.getTime() > MAX_SALE_AGE_MS) return;

  if (!(await claimAcrossTabs(notification.id))) return;
  pruneOldClaims();

  const now = Date.now();
  if (now - lastPlayedAt < MIN_INTERVAL_MS) return;
  lastPlayedAt = now;

  try {
    const sound = getAudio();
    sound.currentTime = 0;
    await sound.play();
  } catch {
    // autoplay bloqueado ou arquivo ausente
  }
}
