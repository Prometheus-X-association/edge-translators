#!/usr/bin/env node
/**
 * Baseline load test for esco-helper.
 *
 * Fully reproducible from the repository, no network or external data needed:
 *   1. Generates a synthetic ESCO ontology from a fixed seed, for every supported language.
 *   2. Serves it from a local HTTP server, so the app loads it exactly as in production
 *      (fetch of `${ESCO_FILES_LOCATION}/${ESCO_FILES_PREFIX}_<lang>.json`).
 *   3. Starts esco-helper (index.js) on a free local port.
 *   4. Sends concurrent requests to each endpoint for a fixed time and reports
 *      throughput and latency percentiles.
 *
 * Usage (from esco-helper/):  npm run test:perf
 * Settings (environment variables, all optional):
 *   PERF_CONCEPTS     synthetic concepts per language     (default 17000, about the size of ESCO)
 *   PERF_CONCURRENCY  requests in flight at once          (default 10)
 *   PERF_DURATION     seconds measured per scenario       (default 10)
 *   PERF_WARMUP       unmeasured requests per scenario    (default 100)
 *   PERF_SEED         seed for the synthetic data         (default 42)
 *   PERF_OUTPUT       path of a JSON file for the results (default: none)
 *
 * Exits with code 1 if any request failed or returned a status other than 200.
 */
'use strict';

const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const ESCO_HELPER_DIR = path.resolve(__dirname, '..', '..');
const LANGUAGES = require(path.join(ESCO_HELPER_DIR, 'lib', 'esco-helper')).constants.esco.supportedLanguages;
const FILE_PREFIX = 'esco_labels_expanded';
const STARTUP_TIMEOUT_MS = 60_000;
const REQUEST_POOL_SIZE = 1000;

const config = {
    concepts: intEnv('PERF_CONCEPTS', 17000),
    concurrency: intEnv('PERF_CONCURRENCY', 10),
    durationSec: intEnv('PERF_DURATION', 10),
    warmupRequests: intEnv('PERF_WARMUP', 100),
    seed: intEnv('PERF_SEED', 42),
    output: process.env.PERF_OUTPUT || null,
};

const VOCABULARY = [
    'data', 'science', 'project', 'management', 'software', 'development', 'analysis', 'customer',
    'service', 'marketing', 'digital', 'machine', 'learning', 'quality', 'assurance', 'financial',
    'reporting', 'network', 'security', 'cloud', 'computing', 'team', 'leadership', 'sales',
    'logistics', 'supply', 'chain', 'health', 'care', 'nursing', 'teaching', 'research', 'design',
    'graphic', 'web', 'mobile', 'database', 'administration', 'engineering', 'mechanical',
    'electrical', 'maintenance', 'planning', 'communication', 'negotiation', 'accounting', 'legal',
    'compliance', 'risk', 'assessment', 'training', 'operations', 'manufacturing', 'construction',
    'safety', 'environmental', 'energy', 'agriculture', 'translation', 'writing', 'apply', 'manage',
    'monitor', 'perform', 'develop', 'ensure', 'coordinate', 'operate', 'evaluate', 'technical',
];

// ---------------------------------------------------------------- synthetic data

function intEnv(name, fallback) {
    const value = Number.parseInt(process.env[name] ?? '', 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Small seeded PRNG (mulberry32), so every run generates the same data. */
function seededRandom(seed) {
    return function () {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

function fakeUri(rand) {
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(rand() * 16).toString(16));
}

function fakeLabel(rand) {
    const words = 1 + Math.floor(rand() * 4);
    return Array.from({ length: words }, () => pick(rand, VOCABULARY)).join(' ');
}

/** Same shape as the real esco_labels_expanded_<lang>.json files: [{ uri, label, type }]. */
function buildOntology({ concepts, seed }) {
    const uriRand = seededRandom(seed);
    const uris = Array.from({ length: concepts }, () => fakeUri(uriRand));
    const ontology = {};
    LANGUAGES.forEach((language, i) => {
        const rand = seededRandom(seed + i + 1);
        const entries = [];
        for (const uri of uris) {
            entries.push({ uri, label: fakeLabel(rand), type: 'preferredLabel' });
            entries.push({ uri, label: fakeLabel(rand), type: 'altLabel' });
            entries.push({ uri, label: fakeLabel(rand), type: 'altLabel' });
            entries.push({ uri, label: fakeLabel(rand), type: 'synonym' });
        }
        ontology[language] = entries;
    });
    return ontology;
}

/** Replaces one character, so the label is at distance <= 1 from a known label. */
function withTypo(rand, label) {
    const i = Math.floor(rand() * label.length);
    const letter = String.fromCharCode(97 + Math.floor(rand() * 26));
    return label.slice(0, i) + letter + label.slice(i + 1);
}

function buildScenarios(ontology, seed) {
    const rand = seededRandom(seed ^ 0x5eed);
    const preferred = ontology.en.filter((entry) => entry.type === 'preferredLabel');
    const sample = () => pick(rand, preferred);
    const pool = (make) => Array.from({ length: REQUEST_POOL_SIZE }, () => JSON.stringify(make()));
    return [
        {
            name: 'getLabel',
            path: '/api/v1/esco/getLabel',
            bodies: pool(() => ({ uri: sample().uri, language: 'en' })),
        },
        {
            name: 'getClosestLabel (exact)',
            path: '/api/v1/esco/getClosestLabel',
            bodies: pool(() => ({ label: sample().label, language: 'en', maxDistance: 0 })),
        },
        {
            name: 'getClosestLabel (typo, maxDistance 2)',
            path: '/api/v1/esco/getClosestLabel',
            bodies: pool(() => ({ label: withTypo(rand, sample().label), language: 'en', maxDistance: 2 })),
        },
        {
            name: 'translate (en -> fr)',
            path: '/api/v1/esco/translate',
            bodies: pool(() => ({ label: sample().label, sourceLanguage: 'en', destLanguage: 'fr', maxDistance: 0 })),
        },
    ];
}

// ---------------------------------------------------------------- processes and servers

function serveOntology(ontology) {
    const files = new Map(
        Object.entries(ontology).map(([language, entries]) => [`/${FILE_PREFIX}_${language}.json`, JSON.stringify(entries)]),
    );
    const server = http.createServer((req, res) => {
        const body = files.get(req.url);
        if (body === undefined) return res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(body);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
}

function startEscoHelper(port, dataUrl) {
    return new Promise((resolve, reject) => {
        const startedAt = performance.now();
        const child = spawn(process.execPath, ['index.js'], {
            cwd: ESCO_HELPER_DIR,
            env: { ...process.env, PORT: String(port), IP: '127.0.0.1', ESCO_FILES_LOCATION: dataUrl, ESCO_FILES_PREFIX: FILE_PREFIX },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`esco-helper did not start within ${STARTUP_TIMEOUT_MS} ms\n${output}`));
        }, STARTUP_TIMEOUT_MS);
        const onOutput = (chunk) => {
            output += chunk;
            if (output.includes('Express app running')) {
                clearTimeout(timer);
                resolve({ child, startupMs: performance.now() - startedAt });
            }
        };
        child.stdout.on('data', onOutput);
        child.stderr.on('data', onOutput);
        child.on('exit', (code) => {
            clearTimeout(timer);
            reject(new Error(`esco-helper exited (code ${code}) before it was ready\n${output}`));
        });
    });
}

// ---------------------------------------------------------------- load generation

async function runScenario(baseUrl, scenario, { concurrency, durationSec, warmupRequests }) {
    const url = baseUrl + scenario.path;
    let next = 0;
    const send = async () => {
        const body = scenario.bodies[next++ % scenario.bodies.length];
        const start = performance.now();
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        await res.arrayBuffer();
        return { ms: performance.now() - start, ok: res.status === 200 };
    };

    for (let i = 0; i < warmupRequests; i++) await send();

    const latencies = [];
    let errors = 0;
    const startedAt = performance.now();
    const deadline = startedAt + durationSec * 1000;
    const worker = async () => {
        while (performance.now() < deadline) {
            try {
                const { ms, ok } = await send();
                latencies.push(ms);
                if (!ok) errors++;
            } catch {
                errors++;
            }
        }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return summarize(scenario.name, latencies, errors, (performance.now() - startedAt) / 1000);
}

function summarize(scenario, latencies, errors, elapsedSec) {
    latencies.sort((a, b) => a - b);
    const percentile = (p) => latencies[Math.max(0, Math.ceil((p / 100) * latencies.length) - 1)] ?? NaN;
    const round = (value) => Math.round(value * 100) / 100;
    const mean = latencies.reduce((sum, ms) => sum + ms, 0) / (latencies.length || 1);
    return {
        scenario,
        requests: latencies.length,
        errors,
        'req/s': round(latencies.length / elapsedSec),
        'mean ms': round(mean),
        'p50 ms': round(percentile(50)),
        'p95 ms': round(percentile(95)),
        'p99 ms': round(percentile(99)),
        'max ms': round(latencies.at(-1) ?? NaN),
    };
}

// ---------------------------------------------------------------- main

async function main() {
    const environment = {
        node: process.version,
        platform: `${os.platform()} ${os.release()} (${os.arch()})`,
        cpu: `${os.cpus()[0]?.model ?? 'unknown'} x ${os.cpus().length}`,
        memory: `${Math.round(os.totalmem() / 2 ** 30)} GiB`,
    };
    console.log('esco-helper baseline load test');
    console.log('  environment:', environment);
    console.log('  settings:   ', config);

    const ontology = buildOntology(config);
    console.log(`  synthetic ontology: ${LANGUAGES.join(', ')}, ${ontology.en.length} entries per language\n`);

    const dataServer = await serveOntology(ontology);
    const dataUrl = `http://127.0.0.1:${dataServer.address().port}`;
    const port = await freePort();
    let app;
    try {
        app = await startEscoHelper(port, dataUrl);
        console.log(`Startup, including loading the ontology: ${Math.round(app.startupMs)} ms\n`);

        const results = [];
        for (const scenario of buildScenarios(ontology, config.seed)) {
            process.stdout.write(`Running "${scenario.name}" for ${config.durationSec}s...\n`);
            results.push(await runScenario(`http://127.0.0.1:${port}`, scenario, config));
        }
        console.log();
        console.table(results);

        if (config.output) {
            const report = { date: new Date().toISOString(), environment, settings: config, startupMs: Math.round(app.startupMs), results };
            fs.writeFileSync(config.output, JSON.stringify(report, null, 2));
            console.log(`Results written to ${config.output}`);
        }

        const errors = results.reduce((sum, result) => sum + result.errors, 0);
        if (errors > 0) console.error(`${errors} request(s) failed or returned a status other than 200`);
        return errors > 0 ? 1 : 0;
    } finally {
        app?.child.kill();
        dataServer.closeAllConnections();
        dataServer.close();
    }
}

main()
    .then((code) => { process.exitCode = code; })
    .catch((error) => { console.error(error); process.exitCode = 1; });
