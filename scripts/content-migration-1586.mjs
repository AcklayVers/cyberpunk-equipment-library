import { hasForeignCompendiumSource, legacyLibraryItemId, sameLegacyRule } from './legacy-migration-source.mjs';

const MODULE_ID = "cyberpunk-equipment-library";
const VERSION = "1.5.87";

const TRACER_IDS = new Set(["bkX4BlWfysEidZJd", "3gqkyGqJgvpi6kI7"]);
const TRACER_ARSENAL_IDS = new Set(['421817b78a5aa908', 'd92b519907da5b60']);
const SPECIAL_WEAPONS = new Set(['fy9yQF5q7N7dE87E', 'cdc9oKbmkw84zD0D']);
const SPECIAL_ARSENAL_IDS = new Set(['79b36b22e7b860d7', 'd6779b7b985bdecd']);

const TRACER_RULE = Object.freeze({
  key: "FlatModifier",
  type: "status",
  value: 1,
  hideIfDisabled: false,
  selector: ["class"],
});

function sourceOf(item) {
  return item?._source ?? item?.toObject?.(false) ?? item ?? {};
}
function values(collection) {
  if (Array.isArray(collection?.contents)) return collection.contents;
  if (typeof collection?.values === "function") return [...collection.values()];
  return [...(collection ?? [])];
}
function isPrimaryActiveGM() {
  const active = values(globalThis.game?.users)
    .filter((user) => user?.active && user?.isGM)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return Boolean(active.length && globalThis.game?.user?.id === active[0].id);
}
function selectors(rule) {
  if (Array.isArray(rule?.selector)) return rule.selector;
  return typeof rule?.selector === "string" ? [rule.selector] : [];
}
function installTracerRule(rules, stockNote) {
  const out = [];
  let inserted = false;
  for (const rule of rules ?? []) {
    if ([1, 2].includes(rule?.value) && sameLegacyRule({ ...rule, value: 1, selector: selectors(rule) }, TRACER_RULE)) {
      if (!inserted) {
        out.push({ ...rule, value: 1 });
        inserted = true;
      }
      continue;
    }
    out.push(rule);
  }
  if (!inserted && stockNote && !out.some(rule => rule?.key === 'FlatModifier' && selectors(rule).includes('class'))) {
    out.push(structuredClone(TRACER_RULE));
  }
  return out;
}
function patchTracerAmmo(source) {
  const system = source.system;
  if (!system) return;
  const oldNote = 'Трассирующие боеприпасы дают +2 бонус состояния к КС класса.';
  const newNote = oldNote.replace('+2', '+1');
  let stockNote = false;
  if (Array.isArray(system.rules)) {
    for (const rule of system.rules) {
      if (rule?.key !== 'Note' || rule.title !== 'Трассирующие боеприпасы' || rule.selector !== '{item|_id}-damage') continue;
      if (rule.text === oldNote) rule.text = newNote;
      if (rule.text === newNote) stockNote = true;
    }
    system.rules = installTracerRule(system.rules, stockNote);
  }
  const text = system.description?.value;
  if (typeof text === 'string') {
    const effect = '<p><strong>Эффект боеприпаса</strong></p><p>Трассирующий след помогает корректировать огонь: пока эти патроны используются для выстрела, вы получаете <strong>+2 бонус состояния к КС класса</strong> для связанной проверки.</p>';
    system.description.value = text.replace(effect, effect.replace('+2', '+1'));
  }
}
function normalizeWeaponDamage(source) {
  if (source?.type !== 'weapon' || hasForeignCompendiumSource(source)) return;
  const damage = source.system?.damage;

  const rebuild = source?.flags?.world?.neonForgeSf2eRebuild;
  if (damage?.dice > 1 && rebuild?.baseDamageDice === 1 && rebuild.derivedDamageDice === damage.dice) {
    damage.dice = 1;
    rebuild.derivedDamageDice = 1;
  }

  for (const subitem of source.system?.subitems ?? []) normalizeWeaponDamage(subitem);
}
function patchSpecialWeapon(source) {
  const system = source.system;
  const meta = source.flags?.world?.neonForgeSourceMeta;
  if (!system || !meta) return;
  if (typeof system.range === 'number' && system.range === meta.range && system.range !== 100) {
    system.range = 100;
    meta.range = 100;
    meta.rangeFeet = 100;
  }
  const damage = system.damage;
  if (damage?.dice === 1 && damage.damageType === 'piercing' && `1${damage.die} piercing` === meta.damage) {
    damage.die = 'd8';
    meta.damage = '1d8 piercing';
  }
}

export function patch1586Source(input) {
  const source = input ?? {};
  if (hasForeignCompendiumSource(source)) return { source, changed: false };
  const id = legacyLibraryItemId(source, 'weapons');
  const arsenal = source.flags?.world?.neonForgeArsenal;
  const legacyArsenal = !source._stats?.compendiumSource && typeof arsenal?.sourcePack === 'string' && arsenal.sourcePack.startsWith('arsenal-');
  if (!id && !legacyArsenal) return { source, changed: false };
  const before = JSON.stringify(source);

  normalizeWeaponDamage(source);
  if (source.type === 'ammo' && (TRACER_IDS.has(id) || (legacyArsenal && TRACER_ARSENAL_IDS.has(arsenal.sourceId)))) {
    patchTracerAmmo(source);
  }
  if (source.type === 'weapon' && (SPECIAL_WEAPONS.has(id) || (legacyArsenal && SPECIAL_ARSENAL_IDS.has(arsenal.sourceId)))) {
    patchSpecialWeapon(source);
  }

  return { source, changed: before !== JSON.stringify(source) };
}

function updateDataForDocument(item) {
  const original = sourceOf(item);
  const patched = patch1586Source(structuredClone(original));
  if (!patched.changed) return null;
  const update = {};
  const oldSystem = original.system ?? {};
  const newSystem = patched.source.system ?? {};

  if (JSON.stringify(oldSystem.damage ?? null) !== JSON.stringify(newSystem.damage ?? null)) update["system.damage"] = newSystem.damage;
  if (oldSystem.range !== newSystem.range) update["system.range"] = newSystem.range;
  if (JSON.stringify(oldSystem.rules ?? []) !== JSON.stringify(newSystem.rules ?? [])) update["system.rules"] = newSystem.rules ?? [];
  if (JSON.stringify(oldSystem.subitems ?? []) !== JSON.stringify(newSystem.subitems ?? [])) update["system.subitems"] = newSystem.subitems ?? [];
  if (oldSystem.description?.value !== newSystem.description?.value) update["system.description.value"] = newSystem.description?.value ?? "";

  const oldWorld = original.flags?.world ?? {};
  const newWorld = patched.source.flags?.world ?? {};
  if (JSON.stringify(oldWorld.neonForgeSf2eRebuild ?? null) !== JSON.stringify(newWorld.neonForgeSf2eRebuild ?? null)) {
    update["flags.world.neonForgeSf2eRebuild"] = newWorld.neonForgeSf2eRebuild;
  }
  if (JSON.stringify(oldWorld.neonForgeSourceMeta ?? null) !== JSON.stringify(newWorld.neonForgeSourceMeta ?? null)) {
    update["flags.world.neonForgeSourceMeta"] = newWorld.neonForgeSourceMeta;
  }
  return Object.keys(update).length ? update : null;
}
async function migrateDocument(item) {
  const update = updateDataForDocument(item);
  if (!update || !item?.update) return false;
  await item.update(update, { render: false, [MODULE_ID]: { migration1586: true } });
  return true;
}
export async function migrate1586Copies() {
  if (!isPrimaryActiveGM()) return 0;
  let updated = 0;
  const docs = [
    ...values(globalThis.game?.items),
    ...values(globalThis.game?.actors).flatMap((actor) => values(actor?.items)),
  ];
  for (const item of docs) {
    try {
      if (await migrateDocument(item)) updated += 1;
    } catch (error) {
      console.warn(`[${MODULE_ID}] ${VERSION}: не удалось обновить ${item?.name ?? item?.id}`, error);
    }
  }
  if (updated) console.info(`[${MODULE_ID}] ${VERSION}: обновлено копий оружия/боеприпасов: ${updated}.`);
  return updated;
}
async function onCreate(item, options = {}, userId = null) {
  if (options?.[MODULE_ID]?.migration1586) return;
  if (userId && globalThis.game?.user?.id && userId !== globalThis.game.user.id) return;
  try {
    await migrateDocument(item);
  } catch (error) {
    console.warn(`[${MODULE_ID}] ${VERSION}: createItem migration failed`, error);
  }
}
if (globalThis.Hooks?.once) Hooks.once("ready", migrate1586Copies);
if (globalThis.Hooks?.on) Hooks.on("createItem", onCreate);
