# esco-helper baseline load test

A small load test for the esco-helper API. You can reproduce it from the repository alone: it needs no network, no Docker and no real ESCO files.

## What it does

1. It builds a synthetic ESCO ontology from a fixed seed for every supported language (`en`, `fr`, `fi`, `es`, `de`). By default that is 17,000 concepts, about the size of ESCO. Each concept has 1 preferred label, 2 alternative labels and 1 synonym, so each language has 68,000 entries. The files have the same shape as `esco_labels_expanded_<lang>.json`.
2. It serves those files from a local HTTP server, so the app loads them through the same `fetch` path it uses in production.
3. It starts `index.js` on a free local port and records how long startup takes, including loading the ontology.
4. For each scenario, it sends some warm-up requests first. It then keeps `PERF_CONCURRENCY` requests in flight for `PERF_DURATION` seconds and reports throughput and latency (mean, p50, p95, p99, max).

| Scenario | Endpoint | Request |
| --- | --- | --- |
| `getLabel` | `POST /api/v1/esco/getLabel` | known URI, `en` |
| `getClosestLabel (exact)` | `POST /api/v1/esco/getClosestLabel` | known label, `maxDistance: 0` |
| `getClosestLabel (typo, maxDistance 2)` | `POST /api/v1/esco/getClosestLabel` | known label with one character changed, `maxDistance: 2` |
| `translate (en -> fr)` | `POST /api/v1/esco/translate` | known label, `maxDistance: 0` |

The test exits with code `1` if any request fails or returns a status other than `200`.

## Run

From `esco-helper/`, after `npm install`:

```bash
npm run test:perf
```

A full run takes about one minute. To change the settings, set these environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PERF_CONCEPTS` | `17000` | synthetic concepts per language |
| `PERF_CONCURRENCY` | `10` | requests in flight at once |
| `PERF_DURATION` | `10` | seconds measured per scenario |
| `PERF_WARMUP` | `100` | unmeasured requests per scenario |
| `PERF_SEED` | `42` | seed for the synthetic data |
| `PERF_OUTPUT` | none | path of a JSON file for the results, to keep as a baseline |

```bash
PERF_CONCURRENCY=50 PERF_DURATION=30 PERF_OUTPUT=baseline.json npm run test:perf
```

## Baseline

Measured with the defaults on Node v25.8.1, Linux x64, Intel Core i9-9880H (16 threads), 31 GiB of RAM. The test client and the server ran on the same machine.

Startup, including loading the ontology: about 1 s.

| Scenario | req/s | mean ms | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| getLabel | 745 | 13 | 12 | 32 | 40 |
| getClosestLabel (exact) | 99 | 100 | 92 | 240 | 289 |
| getClosestLabel (typo, maxDistance 2) | 26 | 373 | 350 | 826 | 948 |
| translate (en -> fr) | 103 | 97 | 90 | 216 | 256 |

## Reading the numbers

- Every lookup is a linear scan over the in-memory ontology on Node's single event loop, so the work is CPU-bound. Raising the concurrency increases latency but not throughput.
- `getClosestLabel` and `translate` compute the Levenshtein distance against every label whose length is within `maxDistance` of the input. A larger `maxDistance` means many more comparisons, which is why the typo scenario is the slowest.
- These figures come from synthetic data. Real ESCO labels have a different length distribution, so absolute numbers will differ. Use the test to compare changes against each other on the same machine, not as a capacity figure for production.
