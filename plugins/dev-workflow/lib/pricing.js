// Prices Claude messages with @pydantic/genai-prices, using its published price list.
// Only this module may import the library: it is at 0.x, so its API may change.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { calcPrice, extractUsage, findProvider, updatePrices, waitForUpdate } from '@pydantic/genai-prices';

const PRICES_URL = 'https://raw.githubusercontent.com/pydantic/genai-prices/refs/heads/main/prices/new_data/v3/data_slim.json';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 5000;
const PROVIDER = { providerId: 'anthropic' };

/** Shared by all repositories, worktrees and skills. */
function cacheFilePath() {
  const cacheHome = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
  return path.join(cacheHome, 'dev-workflow', 'claude-prices.json');
}

/** @returns {{ fetchedAt: number, data: object }|null} null when missing or unreadable */
function readCache() {
  try {
    const { fetchedAt, data } = JSON.parse(fs.readFileSync(cacheFilePath(), 'utf-8'));
    return Number.isFinite(fetchedAt) && data ? { fetchedAt, data } : null;
  } catch {
    return null;
  }
}

function writeCache(cache) {
  const file = cacheFilePath();
  const tmpFile = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Renamed into place, so a parallel run never reads half a file
    fs.writeFileSync(tmpFile, JSON.stringify(cache));
    fs.renameSync(tmpFile, file);
  } catch (error) {
    console.error(`Note: could not cache Claude prices: ${error.message}`);
  }
}

/** Make the library use `data`. Throws, keeping the active prices, when the data is invalid. */
async function activate(data) {
  updatePrices(({ setProviderData }) => setProviderData(data));
  await waitForUpdate();
}

async function download({ fetch, now }) {
  const response = await fetch(PRICES_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const { units, providers } = await response.json();
  const data = { units, providers: providers.filter(({ id }) => id === PROVIDER.providerId) };
  if (data.providers.length === 0) throw new Error('the price list has no Anthropic prices');

  // Activated first, so invalid data never replaces a working cache
  await activate(data);
  writeCache({ fetchedAt: now(), data });
}

/** @returns {Promise<boolean>} false when the cache is missing or invalid */
async function activateCache(cache) {
  if (!cache) return false;
  try {
    await activate(cache.data);
    return true;
  } catch {
    return false;
  }
}

const isPriced = (model) => calcPrice({}, model, PROVIDER) !== null;

/**
 * Activate current prices, downloading them at most once a day, and check that they cover `models`.
 *
 * An unknown Claude model may be newer than the cache, so it causes one more download. Any other
 * unknown model, such as a local one, costs $0.
 *
 * @param {Iterable<string>} models
 * @param {object} deps - { fetch, now }
 * @throws {Error} when there are no prices at all, or none for a Claude model
 */
export async function loadPrices(models, { fetch = globalThis.fetch, now = Date.now } = {}) {
  const cache = readCache();
  const age = cache ? now() - cache.fetchedAt : Infinity;
  // A negative age means the clock moved, which would otherwise keep the cache forever
  const fresh = age >= 0 && age < MAX_AGE_MS && await activateCache(cache);

  let downloadError;
  const tryDownload = async () => {
    try {
      await download({ fetch, now });
    } catch (error) {
      downloadError = error.message;
    }
  };

  if (!fresh) {
    await tryDownload();
    if (downloadError) {
      // Never the library's bundled prices, which lack the newest models
      if (!await activateCache(cache)) {
        throw new Error(`Could not download Claude prices (${downloadError}), and there are no cached ones`);
      }
      const date = new Date(cache.fetchedAt).toISOString().slice(0, 10);
      console.error(`Note: could not download Claude prices (${downloadError}). Using prices from ${date}.`);
    }
  }

  const unpriced = () => [...new Set(models)].filter(model => !isPriced(model));
  const isClaude = (model) => model.startsWith('claude-');

  if (fresh && unpriced().some(isClaude)) await tryDownload();

  const missing = unpriced();
  const missingClaude = missing.filter(isClaude);
  if (missingClaude.length > 0) {
    const reason = downloadError ? ` (download failed: ${downloadError})` : '';
    throw new Error(`No price found for ${missingClaude.join(', ')}${reason}`);
  }
  if (missing.length > 0) console.error(`Note: no price found for ${missing.join(', ')}, counted as $0`);
}

/**
 * Cost of one message in USD, or 0 for a model without prices. Call loadPrices first.
 * @param {{ model: string, timestamp: string|number, usage: object }} message - usage as Claude Code logs it
 * @returns {number}
 */
export function priceMessage({ model, timestamp, usage: rawUsage }) {
  const { usage } = extractUsage(findProvider(PROVIDER), { model, usage: rawUsage });
  const price = calcPrice(usage, model, {
    ...PROVIDER,
    timestamp: new Date(timestamp),
    ...(rawUsage.speed === 'fast' ? { priceContext: { speed: 'fast' } } : {})
  });
  return price?.total_price ?? 0;
}
