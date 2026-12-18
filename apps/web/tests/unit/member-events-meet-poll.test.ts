// Bug: the live button asked for the call link once. When the creator pasted
// the Meet link after the window opened, the strip and the card stayed on
// "Ver a live" for the whole live, until the page reloaded.
import assert from "node:assert/strict";
import test from "node:test";

import { pollMeetLink } from "@/lib/member-events/meet-link-poll";

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

test("asks again until the link exists, then stops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers: (string | null | Error)[] = [null, new Error("rede"), "https://meet.google.com/abc"];
  let calls = 0;
  const found: string[] = [];
  const stop = pollMeetLink(async () => {
    const answer = answers[Math.min(calls++, answers.length - 1)]!;
    if (answer instanceof Error) throw answer;
    return { url: answer };
  }, (url) => found.push(url), 1_000);

  await flush();
  assert.deepEqual([calls, found], [1, []]);
  t.mock.timers.tick(1_000);
  await flush();
  assert.equal(calls, 2);
  t.mock.timers.tick(1_000);
  await flush();
  assert.deepEqual(found, ["https://meet.google.com/abc"]);
  t.mock.timers.tick(10_000);
  await flush();
  assert.equal(calls, 3, "no more requests after the link arrived");
  stop();
});

test("stop ends the retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const stop = pollMeetLink(async () => ((calls += 1), { url: null }), () => {}, 1_000);
  await flush();
  stop();
  t.mock.timers.tick(5_000);
  await flush();
  assert.equal(calls, 1);
});
