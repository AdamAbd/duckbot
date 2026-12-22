#!/usr/bin/env bash
# Run in Google Cloud Shell. This script does not create keys or print tokens.
set -euo pipefail
project=duck-bot-a2a70
pool=duckbot-production
provider=cloudflare
account="duckbot-fcm@$project.iam.gserviceaccount.com"
issuer=https://oidc.cloudflare.com/accounts/70cc9fbf5cbf9fc80e6635d171ecdcf3
subject=worker:6c413003dda043f1876f6d6bc61107f2
resource="projects/1079429075659/locations/global/workloadIdentityPools/$pool"
location=(--project="$project" --location=global)
args=("${location[@]}" --workload-identity-pool="$pool")
condition="assertion.sub == '$subject' && (!('preview_id' in assertion) || assertion.preview_id == '')"
pool_state=$(gcloud iam workload-identity-pools describe "$pool" "${location[@]}" --format='value(name,state)')
[[ "$pool_state" == "$resource"$'\t'ACTIVE ]] || { echo "Check the pool name and state." >&2; exit 1; }
gcloud iam service-accounts describe "$account" --project="$project" --format='value(email)'
# Stop on a conflict. Do not change an existing trust policy.
gcloud iam workload-identity-pools providers create-oidc "$provider" "${args[@]}" \
  --issuer-uri="$issuer" \
  --attribute-mapping="google.subject=assertion.sub" \
  --attribute-condition="$condition"
# Google uses the provider resource URL as the default audience.
echo "Wait for Google IAM to register the provider."
sleep 60
gcloud iam service-accounts add-iam-policy-binding "$account" --project="$project" \
  --member="principal://iam.googleapis.com/$resource/subject/$subject" \
  --role=roles/iam.workloadIdentityUser --condition=None --format=none
gcloud iam workload-identity-pools providers describe "$provider" "${args[@]}" \
  --format='yaml(name,state,oidc.issuerUri,attributeCondition)'
