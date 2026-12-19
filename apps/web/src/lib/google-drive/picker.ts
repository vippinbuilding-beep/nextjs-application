/**
 * Google Drive picker for the video upload: the creator picks an MP4 in their
 * Drive (Google Picker + `drive.file` scope, so we only see the chosen file),
 * the browser downloads it and sends it through the normal resumable upload.
 * Nothing goes through our server. Needs three public env vars; without them
 * the "Google Drive" button stays hidden.
 */
import { validateRecordingFile } from "@vippin/core/domain/recording";

export interface DrivePickerConfig {
  apiKey: string;
  clientId: string;
  appId: string;
}

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export function drivePickerConfig(env: Record<string, string | undefined> = {
  NEXT_PUBLIC_GOOGLE_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_API_KEY,
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
  NEXT_PUBLIC_GOOGLE_APP_ID: process.env.NEXT_PUBLIC_GOOGLE_APP_ID,
}): DrivePickerConfig | null {
  const apiKey = env.NEXT_PUBLIC_GOOGLE_API_KEY?.trim();
  const clientId = env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
  const appId = env.NEXT_PUBLIC_GOOGLE_APP_ID?.trim();
  return apiKey && clientId && appId ? { apiKey, clientId, appId } : null;
}

export function driveDownloadUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
}

/** Maps a Picker document; returns an error message when it cannot be sent. */
export function pickedDriveVideo(doc: {
  id?: unknown;
  name?: unknown;
  mimeType?: unknown;
  sizeBytes?: unknown;
}): { file: PickedDriveFile } | { error: string } {
  const id = typeof doc.id === "string" ? doc.id : "";
  const name = typeof doc.name === "string" && doc.name.trim() ? doc.name.trim() : "video.mp4";
  const mimeType = typeof doc.mimeType === "string" ? doc.mimeType : "";
  const sizeBytes = Number(doc.sizeBytes ?? 0);
  if (!id) return { error: "Não foi possível ler o arquivo do Drive." };
  const invalid = validateRecordingFile({ size: Number.isFinite(sizeBytes) ? sizeBytes : 0, type: mimeType });
  if (invalid) return { error: invalid };
  return { file: { id, name, mimeType, sizeBytes } };
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Não foi possível abrir o Google Drive."));
    document.head.appendChild(script);
  });
}

/* Minimal shapes of the Google globals we use (no extra type package). */
type GoogleGlobal = {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: { access_token?: string; error?: string }) => void;
        error_callback?: (error: { type?: string }) => void;
      }): { requestAccessToken(options?: { prompt?: string }): void };
    };
  };
  picker: any; // eslint-disable-line @typescript-eslint/no-explicit-any
};
type GapiGlobal = { load(name: string, callback: () => void): void };

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(config: DrivePickerConfig): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  await loadScript("https://accounts.google.com/gsi/client");
  const google = (window as unknown as { google: GoogleGlobal }).google;
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: config.clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (!response.access_token) return reject(new Error("Acesso ao Google Drive não autorizado."));
        cachedToken = { value: response.access_token, expiresAt: Date.now() + 50 * 60 * 1000 };
        resolve(response.access_token);
      },
      error_callback: () => reject(new Error("Acesso ao Google Drive não autorizado.")),
    });
    client.requestAccessToken();
  });
}

/** Opens the Picker; resolves the chosen MP4 (and the token to download it) or null when closed. */
export async function pickDriveVideo(
  config: DrivePickerConfig,
): Promise<{ file: PickedDriveFile; token: string } | null> {
  const token = await accessToken(config);
  await loadScript("https://apis.google.com/js/api.js");
  const gapi = (window as unknown as { gapi: GapiGlobal }).gapi;
  await new Promise<void>((resolve) => gapi.load("picker", resolve));
  const google = (window as unknown as { google: GoogleGlobal }).google;
  const picker = google.picker;

  return new Promise((resolve, reject) => {
    const view = new picker.DocsView(picker.ViewId.DOCS_VIDEOS).setMimeTypes("video/mp4").setIncludeFolders(true);
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setLocale("pt-BR")
      .setTitle("Escolha o vídeo (MP4)")
      .setCallback((data: { action?: string; docs?: Record<string, unknown>[] }) => {
        if (data.action === picker.Action.CANCEL) return resolve(null);
        if (data.action !== picker.Action.PICKED || !data.docs?.[0]) return;
        const picked = pickedDriveVideo(data.docs[0]);
        if ("error" in picked) return reject(new Error(picked.error));
        resolve({ file: picked.file, token });
      })
      .build()
      .setVisible(true);
  });
}

/** Downloads the picked file in the browser, reporting 0–100. */
export async function downloadDriveVideo(
  picked: { file: PickedDriveFile; token: string },
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<File> {
  const response = await fetch(driveDownloadUrl(picked.file.id), {
    headers: { Authorization: `Bearer ${picked.token}` },
    signal,
  });
  if (!response.ok || !response.body) throw new Error("Não foi possível baixar o vídeo do Drive.");
  const total = picked.file.sizeBytes || Number(response.headers.get("content-length") ?? 0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) onProgress(Math.min(100, Math.round((received / total) * 100)));
  }
  return new File(chunks as BlobPart[], picked.file.name, { type: picked.file.mimeType || "video/mp4" });
}
