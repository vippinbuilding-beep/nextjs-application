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
