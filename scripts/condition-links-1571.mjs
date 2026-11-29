import { buildSubstanceSources } from "./substances-1555.mjs";
import { catalogItemUpdate1646 } from "./catalog-item-corrections-1646.mjs";

const MODULE_ID = "cyberpunk-equipment-library";
const CANONICAL_SOURCES = buildSubstanceSources({ linkScope: "compendium" });
const BY_ID = new Map(CANONICAL_SOURCES.map((source) => [source._id, source]));
const BY_SIGNATURE = new Map(CANONICAL_SOURCES.map((source) => [substanceSignature(source), source]));

function sourceOf(documentOrSource) {
  return documentOrSource?.toObject?.() ?? documentOrSource?._source ?? documentOrSource ?? null;
}

function substanceFlags(documentOrSource) {
  return sourceOf(documentOrSource)?.flags?.[MODULE_ID] ?? {};
}

function normalizedStage(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : 0;
}

export function substanceSignature(documentOrSource) {
  const flags = substanceFlags(documentOrSource);
  const key = String(flags.dataPool1555Key ?? "").trim();
  const kind = String(flags.dataPool1555Kind ?? "").trim();
  if (!key || !kind) return "";
  return `${key}|${kind}|${normalizedStage(flags.stage)}`;
}

export function substance1571CanonicalFor(documentOrSource) {
  const source = sourceOf(documentOrSource);
  if (!source) return null;
  const id = String(source._id ?? source.id ?? "");
  if (id && BY_ID.has(id)) return BY_ID.get(id) ?? null;
  const signature = substanceSignature(source);
  return signature ? (BY_SIGNATURE.get(signature) ?? null) : null;
}

export function substance1571UpdateData(documentOrSource) {
  return catalogItemUpdate1646(documentOrSource);
}

function isPrimaryGM() {
  const game = globalThis.game;
  const user = game?.user;
  if (!user?.isGM) return false;
  const activeGMs = [...(game?.users ?? [])]
    .filter((candidate) => candidate?.active && candidate?.isGM)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return !activeGMs.length || activeGMs[0]?.id === user.id;
}

async function patchDocument(document) {
  const update = substance1571UpdateData(document);
  if (!update) return false;

  try {
    await document.update(update, { render: false, cpelConditionLinks1571: true });
    return true;
  } catch (error) {
    console.warn("[" + MODULE_ID + "] Не удалось исправить карточку " + document.name, error);
    return false;
  }
}

export async function migrateConditionLinks1571() {
  if (!isPrimaryGM()) return { pack: 0, world: 0, skipped: true };

  const game = globalThis.game;
  const actors = new Set(game.actors ?? []);
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (!token.actorLink && token.actor) actors.add(token.actor);
    }
  }

  let world = 0;
  for (const item of game.items ?? []) {
    if (await patchDocument(item)) world += 1;
  }
  for (const actor of actors) {
    for (const item of actor.items ?? []) {
      if (await patchDocument(item)) world += 1;
    }
  }
  if (world) console.info("[" + MODULE_ID + "] Исправлено карточек: " + world);
  return { pack: 0, world, skipped: false };
}

function patchSourceBeforeCreate(item) {
  if (!item?.updateSource) return;
  const update = substance1571UpdateData(item);
  if (update) item.updateSource(update);
}

if (globalThis.Hooks?.once && globalThis.Hooks?.on) {
  Hooks.once("ready", migrateConditionLinks1571);
  Hooks.on("preCreateItem", (item) => patchSourceBeforeCreate(item));
}
