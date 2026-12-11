#!/usr/bin/env node
// Read-only staging evidence for the API Worker, through the staging Pages origin (the browser path: Pages → service
// binding → Worker → staging Data API). GET requests only; nothing is written anywhere.
// - the release: /api/health (environment, commit, Worker version);
// - a scoped public read: /api/standings?division=harbor-league (status, rows, Server-Timing);
// - timing: N samples each of the standings read and the home dashboard, with median and p95 of the wall time seen
//   here and of the Worker's own Server-Timing total, and the dashboard's Data API rounds.
// Used before and after a Smart Placement change with the same sample count, labelled with --label.
//
// Site: STAGING_SITE_URL, default https://develop.super-league.pages.dev; only *.super-league.pages.dev preview hosts,
// never the production site. Access: the Cloudflare Access service token from the Keychain (docs/worker-staging.md).
// Usage: node scripts/staging-worker-probe.mjs [--samples 30] [--label placement-off]
// Dashboard baseline: add --dashboard [--idle-seconds 60]. See docs/plans/SL-029.md.
import { setTimeout as delay } from 'node:timers/promises';
import { accessHeaders, verifySite } from './staging-media-check.mjs';

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[index] * 10) / 10;
}

export function parseServerTiming(header) {
  const total = /total;dur=([\d.]+)/.exec(header ?? '')?.[1];
  const db = /db;dur=([\d.]+)/.exec(header ?? '')?.[1];
  const rounds = /rounds=(\d+)/.exec(header ?? '')?.[1];
  return { total: total ? Number(total) : null, db: db ? Number(db) : null, rounds: rounds ? Number(rounds) : null };
}

export function summarize(samples) {
  const pick = (key) => samples.map((s) => s[key]).filter((v) => typeof v === 'number');
  return {
    samples: samples.length,
    ok: samples.filter((s) => s.status === 200).length,
    wallMs: { median: percentile(pick('wall'), 50), p95: percentile(pick('wall'), 95) },
    workerTotalMs: { median: percentile(pick('total'), 50), p95: percentile(pick('total'), 95) },
    dbMs: { median: percentile(pick('db'), 50), p95: percentile(pick('db'), 95) },
    maxRounds: pick('rounds').length ? Math.max(...pick('rounds')) : null,
  };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

export function summarizeDashboard(samples) {
  const values = (key) => samples.filter((sample) => sample.ok).map((sample) => sample[key]).filter(Number.isFinite);
  const timings = (key) => {
    const ms = values(key);
    return { p50: percentile(ms, 50), p90: percentile(ms, 90), max: percentile(ms, 100) };
  };
  const ok = samples.filter((sample) => sample.ok).length;
  const totalMs = timings('totalMs');
  return {
    ok, samples: samples.length,
    ttfbMs: timings('ttfbMs'), totalMs, workerMs: timings('total'), dbMs: timings('db'),
    maxRounds: percentile(values('rounds'), 100),
    meetsTarget: samples.length > 0 && ok === samples.length && totalMs.p50 <= 1500 && totalMs.p90 <= 2500,
  };
}

async function dashboardBaseline(get, site, label, sampleCount) {
  const idleSeconds = Number(arg('--idle-seconds', '60'));
  if (!Number.isInteger(idleSeconds) || idleSeconds < 1) throw new Error('--idle-seconds must be a positive integer');

  async function readRelease() {
    const version = await get('/version.json');
    const health = await get('/api/health');
    if (version.body?.commit && health.body?.environment === 'staging' && health.body.commit && version.status === 200 && health.status === 200) {
      return { pages: version.body.commit, worker: health.body.commit, workerVersion: health.body.version ?? null };
    }
    throw new Error(`Could not verify the staging release (Pages ${version.status}, Worker ${health.status}); check Cloudflare Access and the Worker binding`);
  }

  async function measure(division, season) {
    const query = new URLSearchParams({ division });
    if (season) query.set('season', season);
    try {
      const sample = await get(`/api/home/dashboard?${query}`);
      const scope = sample.body?.data?.scope;
      const seasonSlug = scope?.season?.slug ?? null;
      return {
        status: sample.status, season: seasonSlug, ttfbMs: sample.ttfbMs, totalMs: sample.totalMs,
        ok: sample.status === 200 && sample.body?.success === true && scope?.division?.slug === division
          && Boolean(seasonSlug) && (!season || seasonSlug === season),
        ...parseServerTiming(sample.timing),
      };
    } catch (error) {
      return { status: null, ok: false, error: error.name };
    }
  }

  const release = await readRelease();
  const startedAt = new Date().toISOString();
  const divisions = [];
  for (const division of ['harbor-league', 'ridge-cup']) {
    const scope = await measure(division);
    if (!scope.ok) throw new Error(`Could not resolve the current staging season for ${division} (HTTP ${scope.status ?? 'unavailable'})`);
    const first = [];
    const warm = [];
    for (let i = 0; i < 3; i += 1) {
      await delay(idleSeconds * 1000);
      first.push(await measure(division, scope.season));
    }
    for (let i = 0; i < sampleCount; i += 1) {
      await delay(1000);
      warm.push(await measure(division, scope.season));
    }
    divisions.push({ division, season: scope.season, first, warm, summary: summarizeDashboard(warm) });
  }
  const finalRelease = await readRelease();
  const stableRelease = release.pages === finalRelease.pages && release.worker === finalRelease.worker
    && release.workerVersion === finalRelease.workerVersion;
  return {
    item: 'SL-029', site, label, startedAt, recordedAt: new Date().toISOString(), release, finalRelease, stableRelease,
    idleSeconds, firstRequestDefinition: 'First dashboard request from this probe after its idle interval',
    validBaseline: stableRelease && divisions.every(({ first, summary }) => first.every((sample) => sample.ok) && summary.ok === summary.samples),
    divisions,
  };
}

async function main() {
  const site = (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev').replace(/\/+$/, '');
  const problems = verifySite(site);
  if (problems.length) throw new Error(problems.join('; '));
  const headers = accessHeaders();
  const label = arg('--label', 'staging');
  const samples = Math.min(100, Math.max(1, Number(arg('--samples', '30'))));
  if (process.argv.includes('--dashboard')) {
    if (!Number.isInteger(samples)) throw new Error('--samples must be an integer');
    const get = async (path) => {
      const started = performance.now();
      const res = await fetch(`${site}${path}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
      const ttfbMs = performance.now() - started;
      const raw = await res.text();
      const totalMs = performance.now() - started;
      let body = null;
      try { body = JSON.parse(raw); } catch { /* Status and validation report the failed sample. */ }
      return { status: res.status, ttfbMs, totalMs, timing: res.headers.get('Server-Timing'), body };
    };
    const evidence = await dashboardBaseline(get, site, label, samples);
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
    process.exitCode = evidence.validBaseline ? 0 : 1;
    return;
  }
  const get = async (path) => {
    const started = performance.now();
    const res = await fetch(`${site}/api${path}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    const wall = performance.now() - started;
    const body = await res.text();
    return { status: res.status, wall, timing: res.headers.get('Server-Timing'), cache: res.headers.get('Cache-Control'), body };
  };

  const health = await get('/health');
  let release = null;
  try { release = JSON.parse(health.body); } catch { /* not JSON: reported by status */ }
  if (health.status !== 200 || release?.environment !== 'staging') {
    throw new Error(`staging health answered ${health.status}${release ? ` (environment ${release.environment})` : ''}; is the Access token valid and the Worker bound?`);
  }

  const scoped = await get('/standings?division=harbor-league');
  let scopedBody = null;
  try { scopedBody = JSON.parse(scoped.body); } catch { /* reported by status */ }

  const run = async (path) => {
    const out = [];
    for (let i = 0; i < samples; i += 1) {
      const r = await get(path);
      out.push({ status: r.status, wall: r.wall, ...parseServerTiming(r.timing) });
    }
    return summarize(out);
  };
  const standings = await run('/standings?division=harbor-league');
  const dashboard = await run('/home/dashboard?division=harbor-league');

  const evidence = {
    item: 'SL-030',
    label,
    site,
    recordedAt: new Date().toISOString(),
    release: { environment: release.environment, commit: release.commit ?? null, version: release.version ?? null },
    scopedRead: {
      path: '/api/standings?division=harbor-league',
      status: scoped.status,
      success: scopedBody?.success ?? null,
      rows: Array.isArray(scopedBody?.data) ? scopedBody.data.length : null,
      serverTiming: scoped.timing,
      cacheControl: scoped.cache,
    },
    timing: { standings, dashboard },
  };
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stderr.write(`staging-worker-probe: ${error.message}\n`);
    process.exit(1);
  });
}
