#!/usr/bin/env bash
# One-time setup so GitHub can deploy the app to Firebase Hosting by itself.
# Run ONCE in Google Cloud Shell, signed in as measuredichennai@gmail.com:
#   cd ~/measure-di-erp && git pull origin main && bash scripts/setup-github-deploy.sh
# Safe to run again - steps that are already done are skipped.
# No password or key file is created: GitHub proves who it is to Google
# directly ("Workload Identity Federation"), and only pushes to the main
# branch of arsokd/measure-di-erp are accepted.
set -u

PROJECT_ID="measure-di-erp-e79e9"
PROJECT_NUMBER="805261041805"
REPO="arsokd/measure-di-erp"
SA_NAME="github-deployer"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
POOL="github"
PROVIDER="github-repo"

ok()   { echo "  [OK] $*"; }
step() { echo; echo "== $* =="; }

gcloud config set project "$PROJECT_ID" >/dev/null 2>&1

step "1/5 Turning on the two Google services this needs"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com \
  --project "$PROJECT_ID" && ok "services on"

step "2/5 Creating the 'github-deployer' robot account"
if gcloud iam service-accounts describe "$SA_EMAIL" --project "$PROJECT_ID" >/dev/null 2>&1; then
  ok "already exists"
else
  gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT_ID" \
    --display-name "GitHub Actions - Firebase Hosting deploy" && ok "created"
fi

step "3/5 Giving it permission to publish the website only"
for ROLE in roles/firebasehosting.admin roles/run.viewer roles/cloudfunctions.viewer \
            roles/serviceusage.apiKeysViewer roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member "serviceAccount:${SA_EMAIL}" --role "$ROLE" \
    --condition None --quiet >/dev/null && ok "$ROLE"
done

step "4/5 Creating the GitHub trust link"
if gcloud iam workload-identity-pools describe "$POOL" --location global --project "$PROJECT_ID" >/dev/null 2>&1; then
  ok "pool already exists"
else
  gcloud iam workload-identity-pools create "$POOL" --location global \
    --project "$PROJECT_ID" --display-name "GitHub" && ok "pool created"
fi
if gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool "$POOL" \
     --location global --project "$PROJECT_ID" >/dev/null 2>&1; then
  ok "provider already exists"
else
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
    --workload-identity-pool "$POOL" --location global --project "$PROJECT_ID" \
    --display-name "measure-di-erp repo" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository == '${REPO}' && assertion.ref == 'refs/heads/main'" \
    && ok "provider created"
fi

step "5/5 Allowing only this GitHub repo to act as the robot account"
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${REPO}" \
  --quiet >/dev/null && ok "linked"

echo
echo "ALL DONE - setup finished. Send a screenshot of this screen to Claude."
