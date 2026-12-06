#!/usr/bin/env bash
# Copies the parts of Hermes's MIT TypeScript client (apps/shared) the web app uses into
# vendor/hermes/, from a Hermes checkout at a release tag. Run it when catching up with a Hermes
# release, then run the web tests: the recorded gateway sessions catch protocol drift.
#   scripts/vendor-hermes.sh <hermes-checkout> [tag]
set -euo pipefail
src=${1:?usage: vendor-hermes.sh <hermes-checkout> [tag]}
tag=${2:-$(git -C "$src" describe --tags --abbrev=0)}
here=$(cd "$(dirname "$0")/.." && pwd)
out="$here/vendor/hermes"
files=(
  json-rpc-channel.ts json-rpc-gateway.ts gateway-events.ts gateway-contract.generated.ts
  gateway-canonical.ts gateway-text.ts session-http-mutations.ts gateway-types.ts billing-types.ts
  skin.ts reconnect-backoff.ts websocket-url.ts slash.ts slash-input.ts slash-score.ts fuzzy.ts
  color.ts format.ts circular-buffer.ts
)
commit=$(git -C "$src" rev-list -n 1 "$tag")
rm -rf "$out" && mkdir -p "$out"
for f in "${files[@]}"; do
  git -C "$src" show "$commit:apps/shared/src/$f" > "$out/$f"
done
git -C "$src" show "$commit:LICENSE" > "$out/LICENSE"
cat > "$out/SOURCE.md" <<MD
# Vendored from Hermes Agent

These files are copied unchanged from Hermes Agent's \`apps/shared/src\` (MIT, Copyright (c) 2025
Nous Research; see LICENSE here) by \`scripts/vendor-hermes.sh\`. Don't edit them: wrap them in
\`src/gateway/\` instead, so the next copy replaces them cleanly.

- Tag: \`$tag\`
- Commit: \`$commit\`
MD
echo "Vendored ${#files[@]} files from Hermes $tag ($commit)."
