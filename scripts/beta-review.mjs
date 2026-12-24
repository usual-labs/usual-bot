#!/usr/bin/env node
// Hands a TestFlight build to the external test group and sends it to Apple's beta review, through
// the App Store Connect API. The Beta Review workflow runs it; it also runs on a Mac with Node.
//
// Usage: node scripts/beta-review.mjs [--submit] [--build 202611142230] [--platforms mac|iphone]
//                                     [--group "Name"] [--what-to-test "Text"]
//   --submit        without it, only looks everything up and says what it would do
//   --build         a build number, waited for until Apple has processed it (up to an hour); the
//                   newest processed build of each platform by default
//   --platforms     only that one; both by default
//   --group         the external group's name; needed only when there's more than one
//   --what-to-test  the build's What to Test; without it, the build keeps the text it has
//
// The key comes from APP_STORE_CONNECT_KEY_ID with APP_STORE_CONNECT_KEY (the .p8's contents) or
// APP_STORE_CONNECT_KEY_PATH. Set APP_STORE_CONNECT_ISSUER_ID only for a team key.
//
// Both platforms are handled at once, and one that isn't submitted doesn't stop the other. The run
// exits non-zero when either wasn't, after saying why.
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const BUNDLE_ID = "labs.usual.UsualBot";
const API = "https://api.appstoreconnect.apple.com";
const PLATFORMS = { mac: "MAC_OS", iphone: "IOS" };
export const WAIT_MINUTES = 60;
// Builds in these states already went through review, or are in it.
const REVIEWED = ["WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW", "BETA_APPROVED", "IN_BETA_TESTING", "READY_FOR_BETA_TESTING"];
// Apple is still working on these; they turn into one of the others by themselves.
const PENDING = ["PROCESSING", "IN_EXPORT_COMPLIANCE_REVIEW"];

// A problem worth one plain line, without a stack trace.
export class Problem extends Error {}

export class ApiError extends Problem {
  constructor(status, method, path, details) {
    const hint = status === 403 ? " The key isn't allowed to do this." : "";
    super(`App Store Connect answered ${status} to ${method} ${path.split("?")[0]}.${hint} ${details}`.trim());
    this.status = status;
    this.details = details;
  }
}

// What to do with a build, from what App Store Connect lists for it: "wait" while it's missing or
// anything about it is unknown or still processing, "submit" once it's processed and ready,
// "submitted" when it's already in review or past it, and "stop" when it can't be submitted.
// On 2026-12-17 a build was listed as processed before its beta detail existed, and adding it to
// the group then got a 404, so a missing beta state counts as not processed yet.
export function decide(build, betaState) {
  if (!build) return { action: "wait", state: "not listed yet" };
  const processing = build.attributes.processingState;
  if (processing === "FAILED" || processing === "INVALID") {
    return { action: "stop", state: processing, reason: `Apple's processing failed (${processing})` };
  }
  if (processing !== "VALID") return { action: "wait", state: processing || "processing state unknown" };
  if (!betaState || PENDING.includes(betaState)) return { action: "wait", state: betaState || "beta state unknown" };
  if (betaState === "READY_FOR_BETA_SUBMISSION") return { action: "submit", state: betaState };
  if (REVIEWED.includes(betaState)) return { action: "submitted", state: betaState };
  const reasons = {
    PROCESSING_EXCEPTION: "Apple's processing failed (PROCESSING_EXCEPTION)",
    MISSING_EXPORT_COMPLIANCE: "it needs its export compliance answered in App Store Connect",
    BETA_REJECTED: "Apple's beta review rejected it",
    EXPIRED: "it has expired",
  };
  return { action: "stop", state: betaState, reason: reasons[betaState] || `App Store Connect lists it as ${betaState}` };
}

// Apple documents no list of the characters What to Test may hold (none found in the App Store
// Connect API's betaBuildLocalizations reference, 2026-12-24), so only the close and cancel crosses
// changelog lines use for buttons are swapped before sending, for a plain X that still reads.
export const withPlainCrosses = (text) => text.replace(/[✕✖✗✘×⨯❌❎🗙]/gu, "X");

// The characters a 409 names, from "Text for whatsNew contains invalid characters:'[✕]'." A
// list of several is assumed to be separated by commas or spaces.
export function refusedCharacters(details = "") {
  const list = /invalid characters:\s*'\[(.*?)\]'/su.exec(details)?.[1] || "";
  return [...new Set([...list].filter((character) => !/[\s,]/u.test(character)))];
}

// The text without those characters, without the doubled spaces and the spaces before
// punctuation their removal leaves.
export function leaveOut(text, characters) {
  if (!characters.length) return text;
  const left = [...text].filter((character) => !characters.includes(character)).join("");
  if (left === text) return text;
  return left
    .replace(/[^\S\n]{2,}/g, " ")
    .replace(/[^\S\n]+([.,;:!?)])/g, "$1")
    .replace(/^[^\S\n]+|[^\S\n]+$/gm, "")
    .trim();
}

// Hands one platform's build to the group and review. Throws a Problem saying why when it doesn't.
// `api(method, path, body)` and `sleep(ms)` are App Store Connect and the clock; tests fake them.
export async function reviewPlatform(context) {
  try {
    await review(context);
  } catch (error) {
    // Any other answer App Store Connect gave still says which platform wasn't submitted.
    if (!(error instanceof ApiError)) throw error;
    throw new Problem(`${label(context)}: not submitted. ${error.message}`);
  }
}

const label = ({ platform, options }) => `${platform} ${options.build || "(newest processed build)"}`;

async function review({ api, sleep, log, platform, apiPlatform, appId, group, options }) {
  const query = (params) => new URLSearchParams(params).toString();
  const params = {
    "filter[app]": appId,
    "filter[preReleaseVersion.platform]": apiPlatform,
    "filter[expired]": "false",
    sort: "-uploadedDate",
    limit: "1",
    include: "preReleaseVersion,buildBetaDetail",
  };
  if (options.build) params["filter[version]"] = options.build;
  else params["filter[processingState]"] = "VALID";

  // A named build shows up a few minutes after its upload and then processes, which took 25
  // minutes on 2026-12-16. The newest processed build isn't waited for.
  let minutesLeft = options.build ? WAIT_MINUTES : 0;
  const waitAMinute = async () => {
    if (minutesLeft <= 0) return false;
    minutesLeft--;
    await sleep(60_000);
    return true;
  };
  const notSubmitted = (why) => new Problem(`${label({ platform, options })}: not submitted. ${why}`);

  let builds, build, decision, said;
  for (;;) {
    builds = await api("GET", `/v1/builds?${query(params)}`);
    build = builds.data[0];
    const included = (type) => (builds.included || []).find((entry) => entry.type === type)?.attributes || {};
    decision = decide(build, build && included("buildBetaDetails").externalBuildState);
    if (decision.action !== "wait") break;
    if (said !== decision.state) log(`${label({ platform, options })}: waiting for Apple to process it (${decision.state})`);
    said = decision.state;
    if (!(await waitAMinute())) {
      const after = options.build ? `Apple hadn't processed it after ${WAIT_MINUTES} minutes` : "No build is processed yet";
      throw notSubmitted(`${after}; last seen: ${decision.state}.`);
    }
  }
  const version = (builds.included || []).find((entry) => entry.type === "preReleaseVersions")?.attributes.version;
  const name = `${platform} ${version} (${build.attributes.version})`;
  log(`${name}: ${decision.state}`);
  if (decision.action === "stop") throw new Problem(`${name}: not submitted, because ${decision.reason}.`);

  const localizations = await api("GET", `/v1/builds/${build.id}/betaBuildLocalizations`);
  const localization = localizations.data[0];
  const whatToTest = options["what-to-test"];
  if (!whatToTest && !localization?.attributes.whatsNew) {
    throw new Problem(`${name}: not submitted. It has no What to Test; give it with --what-to-test.`);
  }

  const submissions = await api("GET", `/v1/betaAppReviewSubmissions?${query({ "filter[build]": build.id })}`);
  const submitted = submissions.data[0]?.attributes.betaReviewState || (decision.action === "submitted" && decision.state);
  if (submitted) log(`${name}: already submitted, ${submitted}`);

  if (!options.submit) {
    log(`${name}: would ${whatToTest ? "set What to Test, " : ""}add it to the group${submitted ? "" : " and submit it for review"}. Run with --submit to do it.`);
    return;
  }

  if (whatToTest) {
    const send = (whatsNew) =>
      localization
        ? api("PATCH", `/v1/betaBuildLocalizations/${localization.id}`, {
            data: { type: "betaBuildLocalizations", id: localization.id, attributes: { whatsNew } },
          })
        : api("POST", "/v1/betaBuildLocalizations", {
            data: {
              type: "betaBuildLocalizations",
              attributes: { locale: "en-US", whatsNew },
              relationships: { build: { data: { type: "builds", id: build.id } } },
            },
          });
    const text = withPlainCrosses(whatToTest);
    try {
      await send(text);
    } catch (error) {
      // 2026-12-23: one ✕ in one headline kept both platforms from the testers. Apple says which
      // characters it refused, so those are left out and the text is sent once more.
      const refused = error instanceof ApiError && error.status === 409 ? refusedCharacters(error.details) : [];
      const shorter = leaveOut(text, refused);
      if (shorter === text) throw error;
      if (!shorter) {
        throw new Problem(`${name}: not submitted. ${error.message} Nothing would be left of What to Test without ${refused.join(" ")}.`);
      }
      log(`${name}: Apple refused ${refused.join(" ")} in What to Test, so they were left out`);
      await send(shorter);
    }
  }
  if (whatToTest) log(`${name}: What to Test set`);

  // A build Apple has only just processed can still be unknown to the group for a while: that 404
  // is retried in what's left of the wait. A missing group isn't.
  for (said = false; ; ) {
    try {
      await api("POST", `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: "builds", id: build.id }] });
      break;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      if (!/type 'builds'/.test(error.details)) {
        throw new Problem(`${name}: not submitted. App Store Connect doesn't find the group ${group.attributes.name} (404): ${error.details}`);
      }
      if (!said) log(`${name}: the group doesn't see the build yet (404), trying again each minute`);
      said = true;
      if (!(await waitAMinute())) {
        throw new Problem(`${name}: not submitted. The group still didn't see the build at the end of the ${WAIT_MINUTES}-minute wait (404): ${error.details}`);
      }
    }
  }
  log(`${name}: in ${group.attributes.name}`);

  if (submitted) return;
  const submission = await api("POST", "/v1/betaAppReviewSubmissions", {
    data: { type: "betaAppReviewSubmissions", relationships: { build: { data: { type: "builds", id: build.id } } } },
  });
  log(`${name}: submitted for review, ${submission.data.attributes.betaReviewState}`);
}

function token() {
  const id = process.env.APP_STORE_CONNECT_KEY_ID;
  if (!id) throw new Problem("Set APP_STORE_CONNECT_KEY_ID.");
  const pem =
    process.env.APP_STORE_CONNECT_KEY ||
    (process.env.APP_STORE_CONNECT_KEY_PATH && readFileSync(process.env.APP_STORE_CONNECT_KEY_PATH, "utf8"));
  if (!pem) throw new Problem("Set APP_STORE_CONNECT_KEY to the .p8's contents, or APP_STORE_CONNECT_KEY_PATH to the file.");
  const now = Math.floor(Date.now() / 1000);
  const issuer = process.env.APP_STORE_CONNECT_ISSUER_ID;
  // A team key's token names its issuer; an individual key's says it's a user's.
  const who = issuer ? { iss: issuer } : { sub: "user" };
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "ES256", kid: id, typ: "JWT" })}.${part({ ...who, iat: now, exp: now + 15 * 60, aud: "appstoreconnect-v1" })}`;
  // JOSE wants the raw r || s, not the DER Node gives by default.
  const signature = sign("sha256", Buffer.from(body), { key: createPrivateKey(pem), dsaEncoding: "ieee-p1363" });
  return `${body}.${signature.toString("base64url")}`;
}

async function api(method, path, body) {
  const response = await fetch(API + path, {
    method,
    // A fresh token each time: one lasts 15 minutes, and waiting for a build can take longer.
    headers: { authorization: `Bearer ${token()}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const details = (json.errors || []).map((error) => error.detail || error.title).join(" ");
    throw new ApiError(response.status, method, path, details);
  }
  return json;
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      submit: { type: "boolean", default: false },
      build: { type: "string", default: "" },
      platforms: { type: "string", default: "" },
      group: { type: "string", default: "" },
      "what-to-test": { type: "string", default: "" },
    },
  });
  const chosen = options.platforms ? options.platforms.split(/[ ,]+/) : Object.keys(PLATFORMS);
  for (const platform of chosen) if (!PLATFORMS[platform]) throw new Problem(`Pick mac or iphone, not ${platform}.`);
  token(); // fails early when the key is missing

  const query = (params) => new URLSearchParams(params).toString();
  const apps = await api("GET", `/v1/apps?${query({ "filter[bundleId]": BUNDLE_ID })}`);
  const app = apps.data.find((entry) => entry.attributes.bundleId === BUNDLE_ID);
  if (!app) throw new Problem(`No app has ${BUNDLE_ID}.`);

  const groups = await api("GET", `/v1/betaGroups?${query({ "filter[app]": app.id, limit: "200" })}`);
  // Internal groups aren't touched here: one with every build gets each upload by itself.
  for (const entry of groups.data.filter((entry) => entry.attributes.isInternalGroup)) {
    const builds = entry.attributes.hasAccessToAllBuilds ? "gets every build" : "gets only builds added to it";
    console.log(`Internal group: ${entry.attributes.name}, ${builds}`);
  }
  const external = groups.data.filter((entry) => !entry.attributes.isInternalGroup);
  const candidates = external.filter((entry) => !options.group || entry.attributes.name === options.group);
  if (candidates.length !== 1) {
    const names = external.map((entry) => `"${entry.attributes.name}"`).join(", ") || "none";
    throw new Problem(`Name one external group with --group. The app has: ${names}.`);
  }
  const group = candidates[0];
  console.log(`External group: ${group.attributes.name}`);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const results = await Promise.all(
    chosen.map((platform) =>
      reviewPlatform({ api, sleep, log: console.log, platform, apiPlatform: PLATFORMS[platform], appId: app.id, group, options }).then(
        () => true,
        (error) => {
          console.error(error instanceof Problem ? error.message : error);
          return false;
        },
      ),
    ),
  );
  if (results.includes(false)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Problem ? error.message : error);
    process.exitCode = 1;
  });
}
