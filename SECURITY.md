# Security policy

## Supported versions

Security fixes are made on the `main` branch of the Edge Translator
(AI Translator) building block. The project does not publish tagged releases,
so deploy from the latest commit of `main`.

| Version | Supported |
| --- | --- |
| Latest commit of `main` | Yes |
| Older commits | No |

Maintenance commitments are described in [MAINTENANCE.md](MAINTENANCE.md).

## Reporting a vulnerability

Please do not report security vulnerabilities in public GitHub issues,
discussions or pull requests.

Report them privately through GitHub private vulnerability reporting:
https://github.com/Prometheus-X-association/edge-translators/security/advisories/new

Please include:

- the affected commit and component (API, UI, admin, EscoHelper)
- a description of the issue and its possible impact
- steps to reproduce, or a proof of concept
- any suggested fix, if you have one

Use synthetic data in your report. Do not include real CVs, skills profiles
or other personal data.

## Scope

In scope:

- the source of the API (`api/`), UI (`ui/`), admin interface (`admin/`) and
  HeadAI EscoHelper (`esco-helper/`) in this repository
- the data model and ontology files in `data-model/`
- the Dockerfiles, `compose.yaml` and scripts in this repository

Out of scope:

- Edge Translator deployments run by others, and the Elasticsearch and
  PostgreSQL instances they connect it to
- the ESCO and ROME framework data, and the
  `paraphrase-multilingual-mpnet-base-v2` model from Hugging Face
- the development defaults listed under "Notes for integrators"
- vulnerabilities in third-party libraries and container images: please
  report them to their maintainers, and tell us if they affect the
  Edge Translator

## Dependency monitoring

Dependencies are monitored with GitHub Dependabot. Vulnerable dependencies
are updated on the `main` branch.

## Notes for integrators

The Edge Translator processes the skills and job data sent to its API, and
stores translation rules, matchings and provider accounts in Elasticsearch
and PostgreSQL. It runs its language model locally and sends no data to
external AI APIs.

`compose.yaml` and the `.env.dist` files are for local development. Do not
use their defaults in production:

- Elasticsearch runs with security disabled
- PostgreSQL uses a default password
- `api/.env.dist` contains a sample JWT signing key (`API_SECRET_KEY`):
  generate your own
- the user fixtures create accounts with a default password: do not load
  them in production
- every service publishes its port on the host

In production, use your own Elasticsearch and PostgreSQL instances with
authentication enabled, keep them off the public internet, and keep secrets
out of the repository. The EscoHelper downloads ESCO label files from
`ESCO_FILES_LOCATION`: only point it to storage you trust.
