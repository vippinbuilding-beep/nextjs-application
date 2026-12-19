import assert from "node:assert/strict";
import { test } from "node:test";
import { driveDownloadUrl, drivePickerConfig, pickedDriveVideo } from "@/lib/google-drive/picker";

// Pedido do dono (19/12/2026): enviar o vídeo direto do Google Drive.
test("drive picker only turns on with the three public keys", () => {
  assert.equal(drivePickerConfig({}), null);
  assert.equal(drivePickerConfig({ NEXT_PUBLIC_GOOGLE_API_KEY: "k", NEXT_PUBLIC_GOOGLE_CLIENT_ID: "c" }), null);
  assert.deepEqual(
    drivePickerConfig({ NEXT_PUBLIC_GOOGLE_API_KEY: " k ", NEXT_PUBLIC_GOOGLE_CLIENT_ID: "c", NEXT_PUBLIC_GOOGLE_APP_ID: "1" }),
    { apiKey: "k", clientId: "c", appId: "1" },
  );
});

test("a picked Drive file must be an MP4 up to 2 GB", () => {
  assert.deepEqual(pickedDriveVideo({ id: "abc", name: "aula.mp4", mimeType: "video/mp4", sizeBytes: "1000" }), {
    file: { id: "abc", name: "aula.mp4", mimeType: "video/mp4", sizeBytes: 1000 },
  });
  assert.equal("error" in pickedDriveVideo({ id: "abc", mimeType: "video/quicktime", sizeBytes: 10 }), true);
  assert.equal("error" in pickedDriveVideo({ id: "abc", mimeType: "video/mp4", sizeBytes: 3 * 1024 ** 3 }), true);
  assert.equal("error" in pickedDriveVideo({ mimeType: "video/mp4", sizeBytes: 10 }), true);
  assert.match(driveDownloadUrl("a/b"), /files\/a%2Fb\?alt=media/);
});

test("drive picker config: blank keys count as missing", () => {
  assert.equal(
    drivePickerConfig({ NEXT_PUBLIC_GOOGLE_API_KEY: "k", NEXT_PUBLIC_GOOGLE_CLIENT_ID: "c", NEXT_PUBLIC_GOOGLE_APP_ID: "  " }),
    null,
  );
  assert.equal(
    drivePickerConfig({ NEXT_PUBLIC_GOOGLE_API_KEY: "", NEXT_PUBLIC_GOOGLE_CLIENT_ID: "c", NEXT_PUBLIC_GOOGLE_APP_ID: "1" }),
    null,
  );
});

test("drive picker config reads the public env by default", (t) => {
  const keys = ["NEXT_PUBLIC_GOOGLE_API_KEY", "NEXT_PUBLIC_GOOGLE_CLIENT_ID", "NEXT_PUBLIC_GOOGLE_APP_ID"] as const;
  const previous = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  }));
  keys.forEach((key) => delete process.env[key]);
  assert.equal(drivePickerConfig(), null);
  process.env.NEXT_PUBLIC_GOOGLE_API_KEY = "k";
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "c";
  process.env.NEXT_PUBLIC_GOOGLE_APP_ID = "1";
  assert.deepEqual(drivePickerConfig(), { apiKey: "k", clientId: "c", appId: "1" });
});

test("picked Drive file: name fallback, size limit at exactly 2 GB and error texts", () => {
  const twoGb = 2 * 1024 ** 3;
  assert.deepEqual(pickedDriveVideo({ id: "a", name: "   ", mimeType: "video/mp4", sizeBytes: twoGb }), {
    file: { id: "a", name: "video.mp4", mimeType: "video/mp4", sizeBytes: twoGb },
  });
  assert.deepEqual(pickedDriveVideo({ id: "a", name: 42, mimeType: "video/mp4" }), {
    file: { id: "a", name: "video.mp4", mimeType: "video/mp4", sizeBytes: 0 },
  });
  assert.equal(pickedDriveVideo({ id: "a", name: " aula.mp4 ", mimeType: "video/mp4" }).file?.name, "aula.mp4");
  assert.deepEqual(pickedDriveVideo({ id: "a", mimeType: "video/mp4", sizeBytes: twoGb + 1 }), {
    error: "O vídeo pode ter até 2 GB.",
  });
  assert.deepEqual(pickedDriveVideo({ id: "a", mimeType: "video/webm" }), { error: "Envie o vídeo em MP4." });
  assert.deepEqual(pickedDriveVideo({ id: "a" }), { error: "Envie o vídeo em MP4." });
  assert.deepEqual(pickedDriveVideo({ id: 123, mimeType: "video/mp4" }), {
    error: "Não foi possível ler o arquivo do Drive.",
  });
  assert.deepEqual(pickedDriveVideo({ id: "", mimeType: "video/mp4" }), {
    error: "Não foi possível ler o arquivo do Drive.",
  });
});

test("drive scope is only the picked file and the download asks for shared drives", async () => {
  const { DRIVE_SCOPE } = await import("@/lib/google-drive/picker");
  assert.equal(DRIVE_SCOPE, "https://www.googleapis.com/auth/drive.file");
  assert.equal(
    driveDownloadUrl("abc 123"),
    "https://www.googleapis.com/drive/v3/files/abc%20123?alt=media&supportsAllDrives=true",
  );
});
