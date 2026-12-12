import { sanitizeStandaloneItemForRulePreparation } from "./parent-item-rule-guard.mjs";
import { isLibraryPhysicalItem } from "./library-item-scope.mjs";
import {
  installPairedSkillImplantLimit,
  installPairedSkillStackGuard,
  preparePairedSkillImplant,
} from "./paired-skill-implants.mjs";
import { remasterCyberwareTab } from "../neon-forge/runtime/remaster-npc-chrome-bridge.mjs";

const MODULE_ID = "cyberpunk-equipment-library";
const PATCH_MARK = Symbol.for(`${MODULE_ID}.armorResilientZero`);
const RULE_PREPARE_PATCH_MARK = Symbol.for(`${MODULE_ID}.parentItemRulePrepareGuard`);
const QUICKLOCK_SOURCE = "Compendium.sf2e.equipment.Item.2GvHO9VAUNqY4hUX";
const FUMA_SOURCES = new Set([
  `Compendium.${MODULE_ID}.gear.Item.8e86a45a935ccea1`,
  `Compendium.${MODULE_ID}.implants.Item.3ad4485e225e65e5`,
]);

/** Item Activations expects Remaster headers and rendered action glyphs. */
export function normalizeFumaActivationForPreparation(item) {
  if (item?.type !== "equipment") return;
  const source = item._source ?? item;
  const refs = [item.sourceId, source._stats?.compendiumSource, source._stats?.duplicateSource, source.flags?.core?.sourceId]
    .filter(ref => typeof ref === "string" && ref.startsWith("Compendium."));
  if (!refs.some(ref => FUMA_SOURCES.has(ref)) || refs.some(ref => !FUMA_SOURCES.has(ref))) return;
  const description = item.system?.description;
  if (typeof description?.value !== "string") return;
  const glyphs = { Free: "f", "Action 1": "1" };
  const value = description.value.replace(/<p><strong>Активация\s*—\s*([^]*?<\/p>)/gu, (_match, block) =>
    "<p><strong>Активация—" + block
      .replace(/@Glyph\[(Free|Action 1)\]/gu, (_glyph, key) => `<span class="action-glyph">${glyphs[key]}</span>`)
      .replace(/@Trait\[Manipulate\](?:\{[^}]*\})?/gu, "manipulate"));
  if (value !== description.value) item.system.description = { ...description, value };
}

/** SF2e Quicklock still references the display name instead of the speed rune key. */
export function normalizeQuicklockForRulePreparation(item) {
  if (item?.type !== "equipment" || !Array.isArray(item.system?.rules)) return;
  const source = item._source ?? item;
  const refs = [item.sourceId, source._stats?.compendiumSource, source._stats?.duplicateSource, source.flags?.core?.sourceId]
    .filter(ref => typeof ref === "string" && ref.startsWith("Compendium."));
  if (!refs.includes(QUICKLOCK_SOURCE) || refs.some(ref => ref !== QUICKLOCK_SOURCE)) return;

  const affected = rule => rule?.key === "AdjustStrike" && rule.mode === "add"
    && rule.property === "property-runes" && rule.value === "quickstrike"
    && rule.definition?.length === 1 && rule.definition[0] === "item:id:{item|parentItem.id}";
  if (!item.system.rules.some(affected)) return;
  // Copy the prepared array and rule so neither the persisted source nor a
  // shared subitem source is changed. Keep targeting, ignored and predicates.
  item.system.rules = item.system.rules.map(rule => affected(rule) ? { ...rule, value: "speed" } : rule);
}

export function ensureArmorResilientConfig(item) {
  if (!item || item.type !== "armor" || !isLibraryPhysicalItem(item)) return false;
  const traits = item.system?.traits;
  if (!traits) return false;
  const config = (traits.config ??= {});
  if (Number.isFinite(Number(config.resilient))) return false;
  config.resilient = 0;
  return true;
}

Hooks.once("init", () => {
  const proto = CONFIG.Item?.documentClass?.prototype;

  const originalPrepareBaseData = proto?.prepareBaseData;
  if (typeof originalPrepareBaseData === "function" && !originalPrepareBaseData[PATCH_MARK]) {
    function patchedPrepareBaseData(...args) {
      const result = originalPrepareBaseData.apply(this, args);
      // SF2e issue #22075: Armor Expertise evaluates
      // @armor.system.traits.config.resilient even when commercial/tactical
      // armor has no resilient annotation. Treat that missing annotation as 0.
      ensureArmorResilientConfig(this);
      normalizeFumaActivationForPreparation(this);
      return result;
    }

    Object.defineProperty(patchedPrepareBaseData, PATCH_MARK, { value: true });
    proto.prepareBaseData = patchedPrepareBaseData;
  }

  // Existing standalone T-Link/weapon-upgrade copies can still contain a
  // RollOption with {item|parentItem.id}. SF2e resolves RollOption.option in
  // the constructor, so sanitize the prepared rule array immediately before
  // RuleElements.fromOwnedItem() is reached. This runs early enough to protect
  // the first Actor data preparation; setup/ready migration persists the fix.
  const originalPrepareRuleElements = proto?.prepareRuleElements;
  if (typeof originalPrepareRuleElements === "function" && !originalPrepareRuleElements[RULE_PREPARE_PATCH_MARK]) {
    function patchedPrepareRuleElements(...args) {
      normalizeQuicklockForRulePreparation(this);
      if (isLibraryPhysicalItem(this)) sanitizeStandaloneItemForRulePreparation(this);
      return preparePairedSkillImplant(this, remasterCyberwareTab(), () => originalPrepareRuleElements.apply(this, args));
    }
    Object.defineProperty(patchedPrepareRuleElements, RULE_PREPARE_PATCH_MARK, { value: true });
    proto.prepareRuleElements = patchedPrepareRuleElements;
  }
});

Hooks.once("setup", () => {
  installPairedSkillImplantLimit(remasterCyberwareTab());
  installPairedSkillStackGuard(CONFIG.PF2E?.Item?.documentClasses?.equipment);
});
