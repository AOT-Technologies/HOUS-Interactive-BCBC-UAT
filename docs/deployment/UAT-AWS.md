# UAT deployment (AWS)

This repository is the UAT copy of the BC Building Code interactive site, served at
**https://uat.buildingcode.aot-technologies.com**. Every merge into `develop` deploys it.

## How a deploy works

`.github/workflows/deploy-uat.yaml` runs on every push to `develop` (a merged pull request is one):

1. **Build.** The repository's `Dockerfile` is built and pushed to Amazon ECR as
   `bc-buildingcode/app:interactive-uat-sha-<commit>` (AWS account 653405621825, ca-central-1). The
   repository holds the images of every BC application for every environment, so every tag starts
   with the application and the environment (`interactive-uat-` here); the standard is in
   `bc-building-terraform`, `ecr/README.md`. A re-run of
   the same commit reuses its image: ECR tags are immutable.
2. **Deploy.** `.github/scripts/deploy-uat.sh` is sent to the UAT host over AWS Systems Manager. It
   pulls the image, restarts the site on it, checks `/health` and puts the previous image back if the
   check fails. The host's compose file is `.github/scripts/docker-compose.uat.yml`; the site is
   published on the host's loopback port 9090 and the host's nginx forwards the UAT hostname to it.

No password or key is stored in GitHub: the jobs run in the GitHub environment `uat`, log in to AWS
with OIDC, and the AWS role (`AWS_ROLE`, an environment variable) can reach only the UAT host and the
ECR repository. The environment is restricted to the `develop` branch because this repository is public.

## Redeploying or rolling back

Actions -> Deploy to UAT -> Run workflow, with the tag of an image that is already in ECR (for example
`interactive-uat-sha-a1b2c3d`; every run lists its tag in its summary). Leave the tag empty to build and deploy
the branch the workflow is run from.

## Where things live

- AWS (host, certificate, CloudFront, DNS, the CI role): the `bc-building-terraform` repository, `uat/`.
- The old OpenShift and Artifactory workflows (`dev-deploy`, `test-deploy`, `prod-deploy`) and the
  end-to-end workflow that targeted the BC government sites were removed from this repository.
