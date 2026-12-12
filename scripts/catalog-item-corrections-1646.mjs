import { isLibraryItemSource } from "./library-item-scope.mjs";
import { substanceParityUpdate1649 } from "./substance-parity-1649.mjs";
import { sf2eSubstanceParityUpdate } from "./sf2e-substance-parity.mjs";
import { hasMutagenParity1649, mutagenParityUpdate } from "./mutagen-parity-1649.mjs";
import { patchMutagenEffect1616 } from "./mutagen-effects-1616.mjs";
import { pairedSkillImplantUpdate } from "./paired-skill-implants.mjs";

const LIBRARY_PREFIX = "Compendium.cyberpunk-equipment-library.";
const CONDITION_PREFIX = "Compendium.sf2e.conditions.Item.";
const HANDBOOK_PREFIX = "Compendium.sf2e.journals.JournalEntry.S55aqwWIzpQRFhcq.JournalEntryPage.";
const CONDITION_IDS = {
  Deafened: "9PR9y0bi4JPKnHPR",
  Dying: "yZRUzMqrMmfLu0V1",
  Petrified: "dTwPJuKgBQCMxixg",
  Sickened: "fesd1n5eVhpCSS18",
};
export const DEAFENED_UUID = CONDITION_PREFIX + CONDITION_IDS.Deafened;

const CLASS_REFLEX_ITEMS = new Set([
  "UZtfXxhfQyiUeBZT", "V8ZSpy8waysFaYMQ", "czvwpVnZmndZ8C6n", "daYUni8hcED8YgOV",
  "nkusSIvu8AjYRtfT", "zI9A4NAbx1lgeVP6",
]);
const CLASS_FORTITUDE_GRENADES = new Set([
  "LZJliKcfKFaioCET", "O9fWaJihutT2pQGM", "g1524Ammo0000003", "g1524Ammo0000004",
  "g1524Ammo0000011", "g1524Ammo0000019", "g8c2dc55a58facc4", "gee3bab99cfb2e6f",
]);
const MISSING_ICON = "systems/sf2e/icons/unidentified_item_icons/consumable.webp";
const CONSUMABLE_ICON = "systems/sf2e/icons/unidentified_item_icons/other-consumables.webp";
const STAGE_HINT = "Примените только текущую стадию.";
const STAGE_INSTRUCTIONS = "<p><strong>Порядок применения:</strong> учтите спасбросок и указанное время возникновения. " +
  STAGE_HINT + " Если отдельной ссылки для неё нет, внесите её эффекты по описанию.</p>";

export function hasSubstanceStages(description) {
  const text = String(description ?? "").replace(/<[^>]*>/gu, " ").replace(/&nbsp;|&#160;/gi, " ");
  return /(?:Стади[яи]|Stage)\s*\d+\s*:/iu.test(text);
}

function conditionMarkup(text) {
  return text
    .replace(/Compendium\.sf2e\.conditions\.Item\.Deafened(?![A-Za-z0-9])/gu, DEAFENED_UUID)
    .replace(/@Condition\[(Deafened|Dying|Petrified|Sickened)\]/gu,
      (_match, condition) => "@UUID[" + CONDITION_PREFIX + CONDITION_IDS[condition] + "]");
}

function handbookMarkup(text) {
  return text
    .replaceAll(
      HANDBOOK_PREFIX + "q2chuQ4Am5puc9Cc#nochnoe-zrenie-i-silьnoe-nochnoe-zrenie]",
      HANDBOOK_PREFIX + "q2chuQ4Am5puc9Cc#darkvision-and-greater-darkvision]",
    )
    .replaceAll(HANDBOOK_PREFIX + "z68vgV2XWhi1KYEP#ukrytie]", HANDBOOK_PREFIX + "z68vgV2XWhi1KYEP#cover]");
}

function reflexMarkup(text) {
  if (!text.includes("@Check[fortitude|against:class")) return text;
  return text
    .replace(/@Check\[fortitude(?=\|against:class(?:\||\]))/gu, "@Check[reflex")
    .replace(/Стойкости/gu, "Рефлекса")
    .replace(/Стойкость/gu, "Рефлекс");
}

export function usesGrenadeClassFortitude(id) {
  return CLASS_FORTITUDE_GRENADES.has(id);
}

export function grenadeClassFortitudeMarkup(text) {
  if (!/@Check\[reflex\|against:class(?:\||\])/u.test(text)) return text;
  return text
    .replace(/@Check\[reflex(\|against:class(?:\|[^\]]*)?\])(\{Рефлекс(?=[\s}]))?/gu,
      (_match, options, label) => "@Check[fortitude" + options + (label ? "{Стойкость" : ""))
    .replace(/(проверки|проверкой) Рефлекса/gu, "$1 Стойкости")
    .replace(/повторной Рефлекс(?:ю|ом)/gu, "повторной проверкой Стойкости");
}

function updateItem(source, refs, options = {}) {
  const { system = {} } = source;
  const ids = [source._id, ...refs.map(ref => ref.split(".").at(-1))];
  let normalizeSave;
  if (["ammo", "weapon"].includes(source.type)) {
    if (ids.some(usesGrenadeClassFortitude)) normalizeSave = grenadeClassFortitudeMarkup;
    else if (ids.some(id => CLASS_REFLEX_ITEMS.has(id))) normalizeSave = reflexMarkup;
  }
  const update = source.type === "equipment"
    ? ids.map(id => pairedSkillImplantUpdate(source, id)).find(Boolean) ?? {}
    : {};
  for (const key of ["value", "gm"]) {
    const previous = system.description?.[key];
    if (typeof previous !== "string") continue;
    let next = handbookMarkup(conditionMarkup(update["system.description." + key] ?? previous));
    if (normalizeSave) next = normalizeSave(next);
    if (key === "value" && source.type === "consumable" && system.category === "drug" &&
        hasSubstanceStages(next) && /@UUID\[[^\]]+\]\{Применить (?:эффект|стади)/iu.test(next) &&
        !next.includes(STAGE_HINT)) {
      next += STAGE_INSTRUCTIONS;
    }
    if (next !== previous) update["system.description." + key] = next;
  }
  if (Array.isArray(system.rules)) {
    const rules = (update["system.rules"] ?? system.rules).map(rule => {
      if (rule?.key === "GrantItem" && typeof rule.uuid === "string") {
        const uuid = conditionMarkup(rule.uuid);
        return uuid === rule.uuid ? rule : { ...rule, uuid };
      }
      if (rule?.key !== "Note" || typeof rule.text !== "string") return rule;
      let text = conditionMarkup(rule.text);
      if (normalizeSave) text = normalizeSave(text);
      return text === rule.text ? rule : { ...rule, text };
    });
    if (rules.some((rule, index) => rule !== system.rules[index])) update["system.rules"] = rules;
  }
  if (source.type === "consumable" && system.identification?.unidentified?.img === MISSING_ICON) {
    update["system.identification.unidentified.img"] = CONSUMABLE_ICON;
  }
  if (["effect", "consumable"].includes(source.type)) {
    for (const apply of [substanceParityUpdate1649, sf2eSubstanceParityUpdate]) {
      const changes = ids.map(id => apply(source, id, options)).find(Boolean);
      if (changes) Object.assign(update, changes);
    }
  }
  if (source.type === "effect") {
    const id = ids.find(hasMutagenParity1649);
    if (id) {
      const legacy = patchMutagenEffect1616(source);
      if (legacy !== source) update["system.rules"] = legacy.system.rules;
      const changes = mutagenParityUpdate(legacy, id, options);
      if (changes) Object.assign(update, changes);
    }
  }
  if (Array.isArray(system.subitems)) {
    const subitems = system.subitems.map(child => {
      const changes = updateItem(child, []);
      if (!changes) return child;
      const next = structuredClone(child);
      for (const [path, value] of Object.entries(changes)) setItemCorrection(next, path, value);
      return next;
    });
    if (subitems.some((child, index) => child !== system.subitems[index])) update["system.subitems"] = subitems;
  }
  return Object.keys(update).length ? update : null;
}

export function setItemCorrection(source, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  const object = keys.reduce((nested, key) => nested[key], source);
  object[last] = value;
}

export function catalogItemUpdate1646(item, { trusted = false } = {}) {
  const source = item?._source ?? item;
  if (!source) return null;
  const refs = [item.sourceId, source._stats?.compendiumSource, source._stats?.duplicateSource, source.flags?.core?.sourceId]
    .filter(ref => typeof ref === "string" && ref.startsWith("Compendium."));
  if (!trusted && (refs.some(ref => !ref.startsWith(LIBRARY_PREFIX)) || !isLibraryItemSource(item))) return null;
  const actor = item.actor ?? item.parent;
  const existingActorEffect = source.type === "effect" && actor?.items?.has?.(item.id ?? source._id) === true;
  return updateItem(source, refs, { existingActorEffect });
}
