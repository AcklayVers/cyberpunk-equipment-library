import { MUTAGEN_EFFECT_IDS_1616 } from "./data/mutagen-effect-ids-1616.mjs";

const CONDITION = "Compendium.sf2e.conditions.Item.";
const PREYLINE_BONUS = "Compendium.cyberpunk-equipment-library.gear.Item.cpelPreyline1649";
const LEVELS = [1, 3, 11, 17];
const ENERGY = ["acid", "cold", "electricity", "fire"];
const PARITY_FAMILIES = new Set([
  "Capacitor", "Cortex", "Deadweight", "Dermal-Drake", "Duplex", "Feral", "FlexJoint", "Hemofury",
  "Longstep", "Panopticon", "Persona", "Preyline", "Quicksilver", "Reactive Skin", "Scale-Shed",
  "Serenity", "Silver Tongue", "TremorSense", "Warblood",
]);

export function hasMutagenParity1649(canonicalId) {
  return PARITY_FAMILIES.has(MUTAGEN_EFFECT_IDS_1616[canonicalId]);
}

const EFFECT_DURATION = {
  Deadweight: [[1, "minutes"], [10, "minutes"], [1, "hours"], [1, "hours"]],
  FlexJoint: [[1, "minutes"], [10, "minutes"], [1, "hours"], [1, "hours"]],
  Hemofury: [[1, "minutes"], [10, "minutes"], [1, "hours"], [1, "hours"]],
  Persona: [[1, "minutes"], [1, "minutes"], [10, "minutes"], [1, "hours"]],
};
const SAVES = ["fortitude", "reflex"];
const SAVE_VS_SANGUINE = [
  { or: ["disease", "poison", "item:trait:disease", "item:trait:poison", "inflicts:fatigued"] },
];

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const asArray = value => Array.isArray(value) ? value : [value];
const exactSelectors = (rule, expected) =>
  same([...asArray(rule.selector)].sort(), [...asArray(expected)].sort());
const flat = (selector, value, extra = {}) => ({ key: "FlatModifier", selector, value, ...extra });
const note = (selector, text, predicate) => ({ key: "Note", selector, title: "{item|name}", text, predicate });
const degree = (selector, predicate, adjustment) =>
  ({ key: "AdjustDegreeOfSuccess", selector, predicate, adjustment });
const modify = (path, mode, value, extra = {}) => ({ key: "ActiveEffectLike", mode, path, value, ...extra });
const toggleSense = (option, label) =>
  ({ key: "RollOption", domain: "perception", option, label, toggleable: true, value: false });
const allAround = () => modify("system.attributes.flanking.flankable", "override", false);
const perDiePenalty = () => flat("strike-damage", "-@weapon.system.damage.dice");

function replaceRule(rules, predicate, replacement) {
  const index = rules.findIndex(predicate);
  if (index >= 0) rules.splice(index, 1, ...(replacement ? [replacement] : []));
}

function addRule(rules, rule, exists = prior => same(prior, rule)) {
  if (!rules.some(exists)) rules.push(rule);
}

function choiceFlag(flag) {
  return `{item|flags.sf2e.rulesSelections.${flag}}`;
}

function capacitor(rules, tier) {
  const flag = "cpelCapacitorEnergy";
  const rollOption = "cpel-capacitor-energy";
  const selected = choiceFlag(flag);
  addRule(rules, {
    key: "ChoiceSet", flag, rollOption, prompt: "PF2E.SpecificRule.Prompt.EnergyType",
    choices: ENERGY.map(value => ({ label: `PF2E.Trait${value[0].toUpperCase()}${value.slice(1)}`, value })),
  }, rule => rule.key === "ChoiceSet" && rule.flag === flag);
  for (const type of ENERGY) {
    addRule(rules, {
      key: "Weakness", type, value: 5,
      predicate: [{ or: ENERGY.filter(energy => energy !== type).map(energy => `${rollOption}:${energy}`) }],
    });
  }
  addRule(rules, { key: "Resistance", type: selected, value: 5 * (tier + 1) });
  const attack = { selector: "melee-strike-damage", damageType: selected, predicate: [{ not: "item:trait:unarmed" }] };
  addRule(rules, tier === 0
    ? { key: "FlatModifier", value: 1, ...attack }
    : { key: "DamageDice", diceNumber: tier === 3 ? 2 : 1, dieSize: tier === 1 ? "d4" : "d6", ...attack });
}

function reactiveSkin(rules) {
  const option = "cpel-reactive-skin-energy";
  const choices = [
    { label: "PF2E.TraitAcid", value: "acid" },
    { label: "PF2E.TraitCold", value: "cold" },
    { label: "PF2E.TraitElectricity", value: "electricity" },
    { label: "PF2E.TraitFire", value: "fire" },
    { label: "PF2E.TraitSonic", value: "sonic" },
  ];
  addRule(rules, {
    key: "RollOption", domain: "all", option, label: "Reactive Skin · Тип сопротивления",
    toggleable: true, value: true, alwaysActive: true, selection: "acid", suboptions: choices,
  }, rule => rule.key === "RollOption" && rule.option === option);
  for (const { value: type } of choices) {
    addRule(rules, { key: "Resistance", type, value: 5, predicate: [`${option}:${type}`] });
  }
}

function feral(rules, tier) {
  for (const [baseType, damageType, die, traits, img] of [
    ["jaws", "piercing", ["d6", "d8", "d10", "d10"][tier], ["unarmed"], "icons/creatures/abilities/mouth-teeth-long-red.webp"],
    ["claw", "slashing", ["d4", "d6", "d8", "d8"][tier], ["unarmed", "agile"], "icons/commodities/claws/claw-bear-brown-grey.webp"],
  ]) {
    addRule(rules, {
      key: "Strike", slug: `cpel-feral-${baseType}`, category: "unarmed", baseType, group: "brawling",
      label: `PF2E.Weapon.Base.${baseType}`, traits, img, range: null,
      damage: { base: { damageType, die, dice: tier + 1 } },
    }, rule => rule.key === "Strike" && rule.baseType === baseType);
  }
}

function hemofury(rules, tier) {
  const oldPredicate = [{ or: ["item:trait:disease", "item:trait:poison"] }];
  for (const selector of [SAVES, ["fortitude", "reflex", "will"]]) {
    replaceRule(rules, rule => rule.key === "FlatModifier" && exactSelectors(rule, selector)
      && rule.type === "item" && rule.value === tier + 2 && same(rule.predicate, oldPredicate),
    tier < 3 ? flat(SAVES, tier + 2, { type: "item", predicate: SAVE_VS_SANGUINE }) : null);
  }
  if (tier >= 2) addRule(rules, degree("saving-throw", SAVE_VS_SANGUINE, {
    success: "one-degree-better", ...(tier === 3 && { criticalFailure: "one-degree-better" }),
  }));
  addRule(rules, note("damage-received", "После колющего или рубящего урона получите @Damage[1d6[bleed]].",
    [{ or: ["item:damage:type:piercing", "item:damage:type:slashing"] }]));
}

function warblood(rules, tier) {
  const flag = "cpelWarbloodWeapon";
  addRule(rules, {
    key: "ChoiceSet", flag, allowNoSelection: true,
    prompt: "PF2E.SpecificRule.Prompt.Weapon",
    choices: { ownedItems: true, types: ["weapon"], predicate: [
      "item:melee", { or: ["item:hands-held:1", "item:hands-held:2"] },
    ] },
  }, rule => rule.key === "ChoiceSet" && rule.flag === flag);
  addRule(rules, flat(`${choiceFlag(flag)}-attack`, tier + 1, {
    type: "item", predicate: ["item:melee", { or: ["item:hands-held:1", "item:hands-held:2"] }],
  }));
}

/**
 * The stock module IDs determine tiers even when a world copy has a renamed effect or edited level.
 * Returns changed Foundry paths. The caller must resolve the canonical ID from trusted provenance.
 */
export function mutagenParityUpdate(source, canonicalId, { existingActorEffect = false } = {}) {
  if (!hasMutagenParity1649(canonicalId) || source?.type !== "effect" || !Array.isArray(source.system?.rules)) return null;
  const family = MUTAGEN_EFFECT_IDS_1616[canonicalId];
  const rules = structuredClone(source.system.rules);
  const tier = FAMILY_TIERS[canonicalId] ?? LEVELS.indexOf(source.system.level?.value);
  const validTier = tier >= 0 && tier < LEVELS.length;
  const duration = source.system.duration;
  const update = {};
  function fixDuration(value, unit, replacement) {
    if (!replacement || duration?.value !== value || duration?.unit !== unit) return;
    const [nextValue, nextUnit] = replacement;
    if (nextValue !== value) update["system.duration.value"] = nextValue;
    if (nextUnit !== unit) update["system.duration.unit"] = nextUnit;
  }

  switch (family) {
    case "Capacitor":
      if (validTier && !existingActorEffect) capacitor(rules, tier);
      break;
    case "Cortex":
      addRule(rules, modify("inventory.bulk.encumberedAfterAddend", "subtract", 2));
      addRule(rules, modify("inventory.bulk.maxAddend", "subtract", 4));
      break;
    case "Deadweight":
      if (validTier) {
        addRule(rules, flat("saving-throw", tier + 1, {
          type: "item", predicate: [{ or: ["forced-movement", "inflicts:prone"] }],
        }));
      }
      break;
    case "Dermal-Drake":
      if (validTier) {
        addRule(rules, { key: "DexterityModifierCap", value: 2 }, rule => rule.key === "DexterityModifierCap");
        addRule(rules, flat("ac", tier + 4, { type: "item" }), rule => rule.key === "FlatModifier"
          && rule.selector === "ac" && rule.type === "item");
        addRule(rules, flat("skill-check", -1, { predicate: ["action:recall-knowledge"] }));
      }
      break;
    case "Duplex":
      replaceRule(rules, rule => rule.key === "FlatModifier" && rule.type === "item" && rule.value === 3
        && (exactSelectors(rule, ["int-based", "wis-based", "perception"])
          || exactSelectors(rule, ["int-skill-check", "wis-skill-check", "perception"])) && !rule.predicate,
      flat(["int-skill-check", "wis-skill-check"], 3, { type: "item" }));
      addRule(rules, allAround());
      break;
    case "Feral":
      if (validTier) feral(rules, tier);
      break;
    case "FlexJoint": {
      const wrongActions = [{ or: ["action:balance", "action:tumble-through", "action:maneuver-in-flight"] }];
      const actions = [{ or: ["action:escape", "action:squeeze", "action:tumble-through"] }];
      replaceRule(rules, rule => rule.key === "FlatModifier" && rule.selector === "acrobatics" && rule.type === "item"
        && rule.value === tier + 1 && (!rule.predicate || same(rule.predicate, wrongActions)),
      flat("acrobatics", tier + 1, { type: "item", predicate: actions }));
      addRule(rules, modify("system.attributes.reach.base", "add", 5, { phase: "afterDerived" }));
      addRule(rules, perDiePenalty());
      break;
    }
    case "Hemofury":
      if (validTier) hemofury(rules, tier);
      break;
    case "Longstep":
      addRule(rules, { key: "CreatureSize", value: 1, reach: { add: 0 } }, rule => rule.key === "CreatureSize");
      break;
    case "Panopticon":
      addRule(rules, allAround());
      addRule(rules, { key: "Sense", selector: "low-light-vision" });
      addRule(rules, toggleSense("cpel-visual-perception", "Panopticon · Визуальное восприятие"),
        rule => rule.key === "RollOption" && rule.option === "cpel-visual-perception");
      addRule(rules, flat("perception", 2, { type: "item",
        predicate: [{ or: ["visual", "item:trait:visual", "cpel-visual-perception"] }] }));
      break;
    case "Persona":
      addRule(rules, flat(["acrobatics", "crafting", "performance"], "@actor.level",
        { type: "proficiency", slug: "cpel-persona-proficiency" }));
      break;
    case "Preyline": {
      const option = "cpel-preyline-timely-dodge";
      addRule(rules, { key: "EphemeralEffect", affects: "origin", selectors: ["attack-roll"],
        uuid: PREYLINE_BONUS, predicate: [{ or: ["origin:trait:animal", "origin:trait:beast"] }] });
      if (validTier) {
        addRule(rules, { key: "RollOption", domain: "ac", option, toggleable: true, value: false,
          label: "Preyline · Своевременное уклонение (один Удар)" }, rule => rule.option === option);
        addRule(rules, flat("ac", tier + 1, { type: "circumstance", predicate: [option] }));
      }
      break;
    }
    case "Quicksilver":
      if (validTier && !existingActorEffect) addRule(rules, {
        key: "LoseHitPoints", recoverable: false, value: 2 * LEVELS[tier],
      }, rule => rule.key === "LoseHitPoints");
      break;
    case "Reactive Skin":
      reactiveSkin(rules);
      break;
    case "Scale-Shed":
      fixDuration(24, "hours", [1, "minutes"]);
      addRule(rules, { key: "FastHealing", value: 2 }, rule => rule.key === "FastHealing");
      addRule(rules, degree("pd-recovery-check", ["item:damage:type:bleed"], {
        criticalFailure: "to-success", failure: "to-success",
      }));
      break;
    case "Serenity":
      addRule(rules, perDiePenalty());
      break;
    case "Silver Tongue":
      addRule(rules, flat("computers", -2, { type: "item" }));
      addRule(rules, flat("skill-check", -2, { type: "item", predicate: ["action:recall-knowledge"] }));
      break;
    case "TremorSense":
      addRule(rules, { key: "Sense", selector: "echolocation", range: 40, acuity: "precise" });
      addRule(rules, { key: "Sense", selector: "tremorsense", range: 60, acuity: "imprecise" });
      addRule(rules, { key: "GrantItem", uuid: CONDITION + "XgEqL1kFApUbl5Z2", inMemoryOnly: true },
        rule => rule.key === "GrantItem" && rule.uuid === CONDITION + "XgEqL1kFApUbl5Z2");
      addRule(rules, toggleSense("cpel-sensory-perception", "TremorSense · Эхо- или виброчувствительность"),
        rule => rule.key === "RollOption" && rule.option === "cpel-sensory-perception");
      addRule(rules, flat("perception", 2, { type: "item",
        predicate: [{ or: ["using-echolocation", "using-tremorsense", "cpel-sensory-perception"] }] }));
      break;
    case "Warblood":
      if (validTier && !existingActorEffect) warblood(rules, tier);
      break;
  }

  fixDuration(10, "minutes", EFFECT_DURATION[family]?.[tier]);
  if (!same(rules, source.system.rules)) update["system.rules"] = rules;
  return Object.keys(update).length ? update : null;
}

// Only tiers used to calculate a rule or replace a stock duration. Keep copies at the
// canonical tier even when their editable displayed item level has been changed.
const FAMILY_TIERS = Object.fromEntries([
  ["e11d5d27197fff1e", "ecbd793e47641e75", "e4affc0be5c3599f", "ebbd7867e418c61c"],
  ["ebb73bb1ed29b3c0", "ebb49cb0e2034f3c", "efb49259ed03125c", "e87af65855fd584e"],
  ["e1b648be55816b75", "e13b84aa52a3dec7", "eea180bfd6f75d2f", "e8ba7107d611d7ef"],
  ["e8e484899bd7a932", "ea41d9c962e9af21", "e80a0f2f6ca04a31", "edb2bea70791cae7"],
  ["e4f0af289e8f5fb8", "ee986b350d87cce4", "ee1cc51471a2d3ac", "e382a7390063c4f5"],
  ["e60bf0c8a963f9a1", "e9c932b75b5f7c21", "ee6d0cd9bbb8073a", "ea1fd7beb2e6b406"],
  ["e4e72870484d9ed4", "eb3709254302c897", "e09929d7348584eb", "e48c32f9392c97b5"],
  ["e09e1f7b792f297d", "e7218bb709aecfe2", "e35e919aa3f191eb", "e5a3e200811b97f5"],
  ["ea71ca98485f6185", "e47bbf6a5a3b40f6", "e6ab67288f9fe1b6", "eed5a7d089905f92"],
  ["efcd628be7dcab11", "e459e47aed9f3934", "ef784cbccdc1d447", "e3ca5c1e52044c73"],
].flatMap(ids => ids.map((id, tier) => [id, tier])));
