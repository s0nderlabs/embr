#!/usr/bin/env bash
# Runs on the Mac. The box's security group only lets SSH in from the Mac's public IP, and that IP
# rotates (mobile ISP). This adds the current IP to the SSH rule (description "embr Mac auto") and,
# only when it had to add it (the IP really changed), removes earlier "embr Mac" entries that are
# no longer the current IP. Safe to run any time and from several jobs at once: a lock serialises
# concurrent runs, and a rule another run just added counts as success. Prints one line; exit 0
# when the current IP is allowed.
#   ops/standby/allow-my-ip.sh
# Env: EMBR_SG (default the embr box group), AWS_DEFAULT_REGION (default ap-southeast-1).
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-ap-southeast-1}"
SG="${EMBR_SG:-sg-0924a6d3abec114bd}"

# lock (mkdir is atomic); a stale lock older than 2 min is taken over
LOCK="${TMPDIR:-/tmp}/embr-allow-my-ip.lock"
for _ in $(seq 1 60); do
  mkdir "$LOCK" 2>/dev/null && break
  if [[ -n "$(find "$LOCK" -maxdepth 0 -mmin +2 2>/dev/null)" ]]; then rmdir "$LOCK" 2>/dev/null || true; continue; fi
  sleep 1
done
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

ip="$(curl -fsS -m 10 https://checkip.amazonaws.com | tr -d '[:space:]')"
[[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "allow-my-ip: could not read the public IP" >&2; exit 1; }

rules="$(aws ec2 describe-security-groups --group-ids "$SG" \
  --query 'SecurityGroups[0].IpPermissions[?FromPort==`22`].IpRanges[].[CidrIp,Description]' --output text)"

added=0
if ! grep -q "^$ip/32" <<<"$rules"; then
  if err="$(aws ec2 authorize-security-group-ingress --group-id "$SG" \
    --ip-permissions "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$ip/32,Description=\"embr Mac auto\"}]" 2>&1 >/dev/null)"; then
    added=1
  elif ! grep -q "InvalidPermission.Duplicate" <<<"$err"; then
    echo "allow-my-ip: authorize failed: ${err:0:160}" >&2; exit 1
  fi
fi

# Only prune when this run had to add the current IP (a real IP change), so a refresh triggered by
# an unrelated ssh failure never removes a working entry.
removed=0
if [[ $added == 1 ]]; then
  while IFS=$'\t' read -r cidr desc; do
    [[ -z "$cidr" || "$cidr" == "$ip/32" ]] && continue
    [[ "$desc" == embr\ Mac* ]] || continue
    aws ec2 revoke-security-group-ingress --group-id "$SG" \
      --ip-permissions "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$cidr}]" >/dev/null && removed=$((removed + 1))
  done <<<"$rules"
fi

echo "allow-my-ip: $ip/32 $([[ $added == 1 ]] && echo added || echo "already allowed"), $removed stale entr$([[ $removed == 1 ]] && echo y || echo ies) removed"
