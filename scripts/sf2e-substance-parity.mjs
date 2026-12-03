const MODULE_ID = "cyberpunk-equipment-library";
const GEAR_UUID = "Compendium.cyberpunk-equipment-library.gear.Item.";
const COVER_PATH = "flags.system.sharpshooterSerum.coverReduction";
const COVER_EFFECT = "Compendium.sf2e.equipment-effects.Item.DL7GOlVLthV6HJpb";

const ORIGINAL_SERUMS = new Map([
  ["O2N4LHY1XF5Kxnfl", "e6918ae76aa5afce"],
  ["Z7YxFgcDnhlpyDUp", "effc91bf12d591d2"],
  ["UsSses8EzI5Hx5SJ", "e279f10733be5310"],
  ["dWsS0ALBGw1V9fCW", "e3d343d8611db0f7"],
  ["nJYIVq4YK8PGetsh", "e5998f12b3c6a510"],
]);
const OLD_NATIVE_LINKS = new Map([
  ["e6918ae76aa5afce", "UB0yKVxoS0EBXyCO"],
  ["effc91bf12d591d2", "UB0yKVxoS0EBXyCO"],
  ["e279f10733be5310", "uf3Fb7Fm7dSzc7Os"],
  ["e5998f12b3c6a510", "dCDZQr7EBfCALmT2"],
]);
const COVER_REDUCTION = new Map([
  ["e6918ae76aa5afce", 1],
  ["effc91bf12d591d2", 2],
  ["e59968f87969ce8b", 1],
  ["e2955e627d974733", 2],
]);
const COMMANDO_EFFECTS = new Set(["e279f10733be5310", "ec1e1f80258a879b"]);
const INFILTRATOR_EFFECT = "e3d343d8611db0f7";
const MACHINE_MIND_EFFECTS = new Map([
  ["e22c3ceb702957e2", { save: 1, resistance: 5 }],
  ["e1612cddcc49ef11", { save: 2, resistance: 10 }],
  ["e8d3f452c6b5315f", { save: 3, resistance: 15 }],
]);
const MEDPATCH_FORMULAS = new Map([
  ["s1544e5a51c5e140", "1d6"],
  ["s1544e2b3ce86727", "3d6+6"],
  ["s15446c4c102b35f", "5d6+12"],
  ["s1544f3f9d9edd11", "7d6+18"],
  ["s15448cbbbe7b921", "8d6+21"],
  ["s15441ca3b6418b8", "10d6+27"],
]);
const CONVERTED_ELIXIRS = new Map([
  ["s2c7370ed05489d2", ["Sharpshooter Serum (Commercial)", "sharpshooter-serum-commercial"]],
  ["sbdad7b32aa77fcc", ["Sharpshooter Serum (Tactical)", "sharpshooter-serum-tactical"]],
  ["s5615ecc14a7e63c", ["Commando Serum", "commando-serum"]],
  ["s9d929785e12d262", ["Celebrity Serum", "celebrity-serum"]],
]);
const SHIMMER = "s420dc3435e62ad8";
const SELF_USE_OTHER = new Set([
  ...ORIGINAL_SERUMS.keys(),
  SHIMMER,
  "s4c4265f7a85b92e", // Machine Mind, Commercial
  "s2dd15a09ac2699c", // Machine Mind, Tactical
  "s367468f7f005ce0", // Machine Mind, Advanced
  "s15449200c7eb5b0", // Dreamlink
  "s15448b82da63fd6", // Petroleum Bravery
]);

export function shouldAutoApplySf2eSubstance(item) {
  const source = item?._source ?? item;
  if (source?.type !== "consumable" || source.system?.category !== "other") return false;
  const refs = [
    item?.sourceId, source._stats?.compendiumSource, source._stats?.duplicateSource, source.flags?.core?.sourceId,
  ].filter(ref => typeof ref === "string" && ref.startsWith("Compendium."));
  if (refs.some(ref => !ref.startsWith(GEAR_UUID))) return false;
  return refs.length
    ? refs.some(ref => SELF_USE_OTHER.has(ref.slice(GEAR_UUID.length)))
    : SELF_USE_OTHER.has(source._id);
}

function withoutNativeEffectLink(description, id) {
  const prefix = "<p>\\s*@UUID\\[Compendium\\.sf2e\\.equipment-effects\\.Item\\.";
  const suffix = "\\](?:\\{[^}]*\\})?\\s*</p>";
  return description.replace(new RegExp(prefix + id + suffix, "gu"), "");
}

function normalizeActivation(description) {
  return description.replace(
    "<strong>Активация:</strong> ◆ (воздействие)",
    "<strong>Активация:</strong> @Glyph[Action 1] (@Trait[Manipulate]{воздействие})",
  );
}

function commandoDescription(description) {
  return description
    .replace("[[/r 1d10+5 #Временные ОЗ]]", "1d10+5")
    .replace("и увеличивает все ваши Скорости на 5 футов", "и предметный бонус +5 футов ко всем вашим Скоростям");
}

function updateConsumable(source, id, update) {
  const system = source.system;
  const description = system.description?.value;
  const originalEffect = ORIGINAL_SERUMS.get(id);

  if (system.category === "other" && (originalEffect || id === SHIMMER)) {
    const traits = system.traits?.value;
    if (Array.isArray(traits) && traits.includes("consumable") && !traits.includes("serum")) {
      update["system.traits.value"] = [...traits, "serum"];
    }
  }

  const conversion = source.flags?.[MODULE_ID]?.substanceConversion;
  const [sourceName, fileStem] = CONVERTED_ELIXIRS.get(id) ?? [];
  if (sourceName && conversion?.source_name === sourceName) {
    const flagPath = "flags.cyberpunk-equipment-library.substanceConversion";
    if (conversion.source_system === "pf2e") update[flagPath + ".source_system"] = "sf2e";
    if (conversion.source_path === "packs/pf2e/equipment/" + fileStem + ".json") {
      update[flagPath + ".source_path"] = "packs/sf2e/equipment/medical-items/" + fileStem + ".json";
    }
  }

  if (typeof description !== "string") return;
  let next = description;
  if (SELF_USE_OTHER.has(id) || sourceName) next = normalizeActivation(next);
  const nativeId = OLD_NATIVE_LINKS.get(originalEffect);
  if (nativeId && next.includes("@UUID[" + GEAR_UUID + originalEffect + "]")) {
    next = withoutNativeEffectLink(next, nativeId);
  }
  if (id === "s5615ecc14a7e63c") next = commandoDescription(next);
  if (next !== description) update["system.description.value"] = next;

  const formula = MEDPATCH_FORMULAS.get(id);
  if (system.damage == null && system.category === "other" && formula &&
      description.includes("@Damage[(" + formula + ")[healing]]")) {
    update["system.damage"] = { formula, kind: "healing", type: "untyped" };
  }
}

function hasSelector(rule, selector) {
  return rule.selector === selector || (Array.isArray(rule.selector) && rule.selector.includes(selector));
}

function hasType(rule, type) {
  return rule.type === type || (Array.isArray(rule.type) && rule.type.includes(type));
}

function updateEffect(system, id, update, existingActorEffect) {
  const description = system.description?.value;
  const nativeId = OLD_NATIVE_LINKS.get(id);
  const isCommando = COMMANDO_EFFECTS.has(id);
  if (typeof description === "string") {
    let next = nativeId ? withoutNativeEffectLink(description, nativeId) : description;
    if (isCommando) next = commandoDescription(next);
    if (next !== description) update["system.description.value"] = next;
  }

  if (!Array.isArray(system.rules)) return;
  const rules = system.rules;
  const added = [];
  const hasStockIcon = rules.some(rule => rule?.key === "TokenEffectIcon");
  const reduction = COVER_REDUCTION.get(id);
  if (hasStockIcon && reduction) {
    if (!rules.some(rule => rule?.key === "ActiveEffectLike" && rule.path === COVER_PATH)) {
      // The native helper reads this flag. Retain the highest reduction when two doses overlap.
      added.push({ key: "ActiveEffectLike", mode: "upgrade", path: COVER_PATH, priority: 51, value: reduction });
    }
    if (!rules.some(rule => rule?.key === "EphemeralEffect" && rule.uuid === COVER_EFFECT)) {
      added.push({
        key: "EphemeralEffect", affects: "target", selectors: ["ranged-strike-attack-roll"], uuid: COVER_EFFECT,
      });
    }
  }
  if (hasStockIcon && isCommando) {
    if (!existingActorEffect && !rules.some(rule => rule?.key === "TempHP") &&
        (system.badge == null || (system.badge.type === "formula" && system.badge.value === "1d10+5"))) {
      if (system.badge == null) {
        update["system.badge"] = { evaluate: true, labels: null, reevaluate: null, type: "formula", value: "1d10+5" };
      }
      added.push({ key: "TempHP", value: "@item.badge.value" });
    }
    if (!rules.some(rule => rule?.key === "FlatModifier" && hasSelector(rule, "all-speeds"))) {
      added.push({ key: "FlatModifier", selector: "all-speeds", type: "item", value: 5 });
    }
  }
  if (hasStockIcon && id === INFILTRATOR_EFFECT &&
      !rules.some(rule => rule?.key === "FlatModifier" && hasSelector(rule, "skill-check"))) {
    added.push({
      key: "FlatModifier", predicate: [{ or: ["action:sneak", "action:disable-a-device"] }],
      selector: "skill-check", type: "item", value: 1,
    });
  }
  const machineMind = MACHINE_MIND_EFFECTS.get(id);
  if (machineMind && rules.some(rule => rule?.key === "Resistance" && hasType(rule, "mental"))) {
    if (!rules.some(rule => rule?.key === "FlatModifier" && hasSelector(rule, "saving-throw"))) {
      added.push({
        key: "FlatModifier", selector: "saving-throw", type: "item", value: machineMind.save,
        predicate: ["item:trait:mental"],
      });
    }
    if (!rules.some(rule => rule?.key === "Weakness" && hasType(rule, "electricity"))) {
      added.push({ key: "Weakness", type: "electricity", value: machineMind.resistance });
    }
  }
  if (added.length) update["system.rules"] = [...rules, ...added];
}

export function sf2eSubstanceParityUpdate(source, canonicalId = source?._id, { existingActorEffect = false } = {}) {
  if (!source?.system) return null;
  const update = {};
  if (source.type === "consumable") updateConsumable(source, canonicalId, update);
  if (source.type === "effect") updateEffect(source.system, canonicalId, update, existingActorEffect);
  return Object.keys(update).length ? update : null;
}
