// Tests for scripts/beta-review.mjs against a faked App Store Connect: no network, no sleeping.
// Run with `node --test scripts/*.test.mjs`; scripts/check.sh does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, Problem, WAIT_MINUTES, decide, reviewPlatform } from "./beta-review.mjs";

const valid = { attributes: { processingState: "VALID" } };

test("decide waits while anything about the build is missing, unknown or processing", () => {
  assert.equal(decide(undefined).action, "wait");
  assert.equal(decide({ attributes: {} }).action, "wait");
  assert.equal(decide({ attributes: { processingState: "PROCESSING" } }).action, "wait");
  // 2026-12-17: processed, but no beta detail yet, and the group answered 404.
  assert.equal(decide(valid, undefined).action, "wait");
  assert.equal(decide(valid, "PROCESSING").action, "wait");
  assert.equal(decide(valid, "IN_EXPORT_COMPLIANCE_REVIEW").action, "wait");
});

test("decide submits only a processed build that's ready for submission", () => {
  assert.equal(decide(valid, "READY_FOR_BETA_SUBMISSION").action, "submit");
});

test("decide says a build in review or past it was already submitted", () => {
  for (const state of ["WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW", "BETA_APPROVED", "IN_BETA_TESTING", "READY_FOR_BETA_TESTING"]) {
    assert.equal(decide(valid, state).action, "submitted", state);
  }
});

test("decide stops on a build that can't be submitted", () => {
  assert.equal(decide({ attributes: { processingState: "FAILED" } }).action, "stop");
  assert.equal(decide({ attributes: { processingState: "INVALID" } }).action, "stop");
  for (const state of ["PROCESSING_EXCEPTION", "MISSING_EXPORT_COMPLIANCE", "BETA_REJECTED", "EXPIRED", "SOMETHING_NEW"]) {
    assert.equal(decide(valid, state).action, "stop", state);
  }
});

// A fake App Store Connect: `listings` are the answers to each GET of the build in turn (the last
// one repeats), and `groupAnswers` those to each POST adding it to the group.
function fake({ listings, groupAnswers = [], localizationAnswers = [], localization = { id: "l1", attributes: { whatsNew: "" } }, reviewState } = {}) {
  const calls = [];
  const sent = [];
  let localized = 0;
  const lines = [];
  let sleeps = 0;
  let listed = 0;
  let added = 0;
  const api = async (method, path, body) => {
    calls.push(`${method} ${path.split("?")[0]}`);
    if (method === "GET" && path.startsWith("/v1/builds?")) return listings[Math.min(listed++, listings.length - 1)];
    if (method === "GET" && path.endsWith("/betaBuildLocalizations")) return { data: localization ? [localization] : [] };
    if (method === "GET" && path.startsWith("/v1/betaAppReviewSubmissions")) {
      return { data: reviewState ? [{ attributes: { betaReviewState: reviewState } }] : [] };
    }
    if (path.includes("/relationships/builds")) {
      const answer = groupAnswers[added++];
      if (answer) throw answer;
      return {};
    }
    if (path.startsWith("/v1/betaBuildLocalizations")) {
      sent.push(body.data.attributes.whatsNew);
      const answer = localizationAnswers[localized++];
      if (answer) throw answer;
      return { data: { id: "l1" } };
    }
    if (method === "POST" && path === "/v1/betaAppReviewSubmissions") return { data: { attributes: { betaReviewState: "WAITING_FOR_REVIEW" } } };
    return { data: { id: "x" }, body };
  };
  const context = {
    api,
    sleep: async () => void sleeps++,
    log: (line) => lines.push(line),
    platform: "iphone",
    apiPlatform: "IOS",
    appId: "app",
    group: { id: "g1", attributes: { name: "Beta Testers" } },
    options: { build: "202612172230", submit: true, "what-to-test": "New things" },
  };
  return { context, calls, lines, sent, sleeps: () => sleeps };
}

const listing = (processingState, externalBuildState) => ({
  data: processingState ? [{ id: "b1", attributes: { version: "202612172230", processingState } }] : [],
  included: [
    { type: "preReleaseVersions", attributes: { version: "0.8.0" } },
    ...(externalBuildState ? [{ type: "buildBetaDetails", attributes: { externalBuildState } }] : []),
  ],
});
const submittedCalls = (calls) => calls.filter((call) => call.startsWith("POST /v1/betaAppReviewSubmissions"));
const groupCalls = (calls) => calls.filter((call) => call.includes("/relationships/builds"));

test("a build that isn't listed, then processing, then has no beta state is waited for, then submitted", async () => {
  const { context, calls, lines, sleeps } = fake({
    listings: [listing(), listing("PROCESSING"), listing("VALID"), listing("VALID", "READY_FOR_BETA_SUBMISSION")],
  });
  await reviewPlatform(context);
  assert.equal(sleeps(), 3);
  assert.equal(groupCalls(calls).length, 1);
  assert.equal(submittedCalls(calls).length, 1);
  assert.ok(lines.includes("iphone 0.8.0 (202612172230): submitted for review, WAITING_FOR_REVIEW"));
});

test("a build still not processed when the wait runs out isn't touched, and the error says so", async () => {
  const { context, calls, sleeps } = fake({ listings: [listing("VALID")] });
  await assert.rejects(reviewPlatform(context), (error) => {
    assert.ok(error instanceof Problem);
    assert.equal(
      error.message,
      `iphone 202612172230: not submitted. Apple hadn't processed it after ${WAIT_MINUTES} minutes; last seen: beta state unknown.`,
    );
    return true;
  });
  assert.equal(sleeps(), WAIT_MINUTES);
  assert.equal(groupCalls(calls).length, 0);
  assert.equal(submittedCalls(calls).length, 0);
});

test("without a build number, a build that isn't ready fails at once", async () => {
  const { context, sleeps } = fake({ listings: [listing("VALID")] });
  context.options.build = "";
  await assert.rejects(reviewPlatform(context), /No build is processed yet; last seen: beta state unknown/);
  assert.equal(sleeps(), 0);
});

test("a build that failed processing ends with why, without waiting", async () => {
  const { context, calls, sleeps } = fake({ listings: [listing("FAILED")] });
  await assert.rejects(reviewPlatform(context), /iphone 0\.8\.0 \(202612172230\): not submitted, because Apple's processing failed \(FAILED\)/);
  assert.equal(sleeps(), 0);
  assert.equal(groupCalls(calls).length, 0);
});

test("a build already in review is added to the group but not submitted again", async () => {
  const { context, calls, lines } = fake({ listings: [listing("VALID", "WAITING_FOR_BETA_REVIEW")] });
  await reviewPlatform(context);
  assert.ok(lines.includes("iphone 0.8.0 (202612172230): already submitted, WAITING_FOR_BETA_REVIEW"));
  assert.equal(groupCalls(calls).length, 1);
  assert.equal(submittedCalls(calls).length, 0);
});

const buildNotFound = new ApiError(404, "POST", "/v1/betaGroups/g1/relationships/builds", "There is no resource of type 'builds' with id 'b1'");
const groupNotFound = new ApiError(404, "POST", "/v1/betaGroups/g1/relationships/builds", "There is no resource of type 'betaGroups' with id 'g1'");

test("a 404 because the group doesn't see the build yet is retried", async () => {
  const { context, calls, lines, sleeps } = fake({
    listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")],
    groupAnswers: [buildNotFound, buildNotFound],
  });
  await reviewPlatform(context);
  assert.equal(sleeps(), 2);
  assert.equal(groupCalls(calls).length, 3);
  assert.equal(submittedCalls(calls).length, 1);
  assert.ok(lines.some((line) => line.includes("the group doesn't see the build yet (404)")));
});

test("the 404 retries share the processing wait's cap", async () => {
  const { context, calls, sleeps } = fake({
    listings: [listing("VALID"), listing("VALID", "READY_FOR_BETA_SUBMISSION")],
    groupAnswers: Array(WAIT_MINUTES + 5).fill(buildNotFound),
  });
  await assert.rejects(reviewPlatform(context), /not submitted\. The group still didn't see the build at the end of the 60-minute wait \(404\)/);
  assert.equal(sleeps(), WAIT_MINUTES);
  assert.equal(submittedCalls(calls).length, 0);
});

test("a 404 because the group is missing isn't retried", async () => {
  const { context, sleeps } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")], groupAnswers: [groupNotFound] });
  await assert.rejects(reviewPlatform(context), /doesn't find the group Beta Testers \(404\)/);
  assert.equal(sleeps(), 0);
});

test("any other error from App Store Connect still names the platform and build", async () => {
  const { context } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")], groupAnswers: [new ApiError(500, "POST", "/v1/x", "Oops")] });
  await assert.rejects(reviewPlatform(context), (error) => {
    assert.equal(error.message, "iphone 202612172230: not submitted. App Store Connect answered 500 to POST /v1/x. Oops");
    return true;
  });
});

test("a dry run changes nothing", async () => {
  const { context, calls, lines } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")] });
  context.options.submit = false;
  await reviewPlatform(context);
  assert.ok(calls.every((call) => call.startsWith("GET")));
  assert.ok(lines.at(-1).includes("would set What to Test, add it to the group and submit it for review"));
});

// 2026-12-23: Apple refused a headline with ✕ in it, and neither platform reached the testers.
const refused = (method, characters) =>
  new ApiError(409, method, method === "PATCH" ? "/v1/betaBuildLocalizations/l1" : "/v1/betaBuildLocalizations", `Text for whatsNew contains invalid characters:'[${characters}]'.`);
const localizationCalls = (calls) => calls.filter((call) => call.includes("/v1/betaBuildLocalizations") && !call.startsWith("GET"));

for (const [method, localization] of [["PATCH", undefined], ["POST", null]]) {
  test(`${method}: a close or cancel cross is sent as a plain X`, async () => {
    const { context, sent, calls } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")], localization });
    context.options["what-to-test"] = "Stop and ✕ no longer look disabled; ✖ ✗ ✘ × too";
    await reviewPlatform(context);
    assert.deepEqual(sent, ["Stop and X no longer look disabled; X X X X too"]);
    assert.deepEqual(localizationCalls(calls), [`${method} /v1/betaBuildLocalizations${method === "PATCH" ? "/l1" : ""}`]);
  });

  test(`${method}: characters Apple refuses are left out once, and the build still reaches the group and review`, async () => {
    const { context, sent, calls, lines } = fake({
      listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")],
      localization,
      localizationAnswers: [refused(method, "★, ☂")],
    });
    context.options["what-to-test"] = "Stars ★ and umbrellas ☂ , gone.";
    await reviewPlatform(context);
    assert.deepEqual(sent, ["Stars ★ and umbrellas ☂ , gone.", "Stars and umbrellas, gone."]);
    assert.ok(lines.includes("iphone 0.8.0 (202612172230): Apple refused ★ ☂ in What to Test, so they were left out"));
    assert.equal(groupCalls(calls).length, 1);
    assert.equal(submittedCalls(calls).length, 1);
  });

  test(`${method}: a second refusal stops with Apple's words`, async () => {
    const { context, sent, calls } = fake({
      listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")],
      localization,
      localizationAnswers: [refused(method, "★"), refused(method, "☂")],
    });
    context.options["what-to-test"] = "Stars ★ and umbrellas ☂";
    await assert.rejects(reviewPlatform(context), (error) => {
      assert.ok(error instanceof Problem);
      assert.match(error.message, /^iphone 202612172230: not submitted\. App Store Connect answered 409 .* contains invalid characters:'\[☂\]'\.$/);
      return true;
    });
    assert.equal(sent.length, 2);
    assert.equal(groupCalls(calls).length, 0);
  });
}

test("a retry never sends an empty What to Test", async () => {
  const { context, sent, calls } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")], localizationAnswers: [refused("PATCH", "★")] });
  context.options["what-to-test"] = " ★ ★ ";
  await assert.rejects(reviewPlatform(context), /not submitted\. .*invalid characters.* Nothing would be left of What to Test without ★\./);
  assert.equal(sent.length, 1);
  assert.equal(groupCalls(calls).length, 0);
});

test("a 409 that names no character, or none in the text, isn't retried", async () => {
  for (const answer of [refused("PATCH", "♞"), new ApiError(409, "PATCH", "/v1/betaBuildLocalizations/l1", "Something else.")]) {
    const { context, sent } = fake({ listings: [listing("VALID", "READY_FOR_BETA_SUBMISSION")], localizationAnswers: [answer] });
    await assert.rejects(reviewPlatform(context), /answered 409/);
    assert.equal(sent.length, 1);
  }
});
