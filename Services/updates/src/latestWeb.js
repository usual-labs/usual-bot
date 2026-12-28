// The newest image of Usual Bot for the web, for `web` in `/v1/latest`. GitHub Actions publishes
// ghcr.io/usual-labs/usual-bot-web with each TestFlight build, tagged with its build number, and
// labels each image with its version. The registry answers anonymous pulls of a public image.

const REGISTRY = "https://ghcr.io";
const IMAGE = "usual-labs/usual-bot-web";
const INDEXES = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

/**
 * `{ version, build }` of the newest published build, or null when there's none yet. Gives up after
 * five seconds: the apps' answer waits for this one.
 */
export async function latestWeb(get = fetch, signal = AbortSignal.timeout(5000)) {
  const auth = await get(`${REGISTRY}/token?scope=repository:${IMAGE}:pull`, { signal });
  if (!auth.ok) throw new Error(`The registry answered ${auth.status} for a token.`);
  const headers = { Authorization: `Bearer ${(await auth.json()).token}` };
  const ask = async (path, accept) => {
    const response = await get(`${REGISTRY}${path}`, { headers: accept ? { ...headers, Accept: accept } : headers, signal });
    if (!response.ok) throw new Error(`The registry answered ${response.status} for ${path.split("?")[0]}.`);
    return response;
  };

  // Build numbers only: `latest` and release versions name the same images.
  const builds = [];
  let next = `/v2/${IMAGE}/tags/list?n=1000`;
  for (let page = 0; next && page < 10; page++) {
    const response = await ask(next);
    builds.push(...((await response.json()).tags ?? []).filter((tag) => /^\d+$/.test(tag)));
    next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1] ?? null;
  }
  if (!builds.length) return null;
  const build = builds.reduce((a, b) => (BigInt(b) > BigInt(a) ? b : a));

  // The version is a label on the image's config. A multi-platform tag names an index; any real
  // platform's image carries the same labels (the attestations are "unknown/unknown").
  let manifest = await (await ask(`/v2/${IMAGE}/manifests/${build}`, INDEXES)).json();
  if (manifest.manifests) {
    const image = manifest.manifests.find((entry) => entry.platform?.os && entry.platform.os !== "unknown");
    if (!image) return { version: null, build };
    manifest = await (await ask(`/v2/${IMAGE}/manifests/${image.digest}`, INDEXES)).json();
  }
  const config = await (await ask(`/v2/${IMAGE}/blobs/${manifest.config.digest}`)).json();
  return { version: config.config?.Labels?.["org.opencontainers.image.version"] ?? null, build };
}
