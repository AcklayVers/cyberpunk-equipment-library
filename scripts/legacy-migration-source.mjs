import { isLibraryItemSource } from './library-item-scope.mjs';

const MODULE_ID = 'cyberpunk-equipment-library';

function compendiumRefs(source) {
  return [source._stats?.compendiumSource, source.flags?.core?.sourceId, source.sourceId, source._stats?.duplicateSource]
    .filter(ref => typeof ref === 'string' && ref.startsWith('Compendium.'));
}

export function hasForeignCompendiumSource(source) {
  return compendiumRefs(source).some(ref => !ref.startsWith(`Compendium.${MODULE_ID}.`));
}

export function legacyLibraryItemId(source, pack) {
  if (hasForeignCompendiumSource(source)) return null;
  const refs = compendiumRefs(source);
  const prefix = `Compendium.${MODULE_ID}.${pack}.`;
  if (refs.length) {
    const ref = refs.find(value => value.startsWith(prefix));
    return ref?.slice(prefix.length).replace(/^Item\./u, '') ?? null;
  }
  return isLibraryItemSource(source) ? source._id ?? null : null;
}

export function isLegacyPkt(source) {
  return source.flags?.['cyberpunk-remaster']?.pktOnly === true || String(source.name ?? '').startsWith('ПКТ:');
}

// SF2e can write an explicit false for a rule's default ignored field.
function comparableRule(value) {
  if (Array.isArray(value)) return value.map(comparableRule);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort()
    .filter(key => key !== 'ignored' || value[key] !== false)
    .map(key => [key, comparableRule(value[key])]));
}

export function sameLegacyRule(rule, expected) {
  return JSON.stringify(comparableRule(rule)) === JSON.stringify(comparableRule(expected));
}

export function legacyItemDocuments(game = globalThis.game) {
  const values = collection => collection?.contents ?? Array.from(collection?.values?.() ?? []);
  const documents = [...values(game?.items)];
  for (const actor of values(game?.actors)) documents.push(...values(actor?.items));
  for (const scene of values(game?.scenes)) {
    for (const token of values(scene?.tokens)) {
      if (token.actorLink === true || token._source?.actorLink === true) continue;
      documents.push(...values((token.actor ?? token.delta?.syntheticActor)?.items));
    }
  }
  return new Set(documents);
}
