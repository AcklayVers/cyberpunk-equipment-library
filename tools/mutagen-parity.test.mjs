import assert from "node:assert/strict";
import test from "node:test";

import { patchMutagenEffect1616 } from "../scripts/mutagen-effects-1616.mjs";
import { mutagenParityUpdate } from "../scripts/mutagen-parity-1649.mjs";

const custom = { key: "RollOption", domain: "all", option: "my-homebrew" };
const flat = (selector, value, type, predicate) =>
  ({ key: "FlatModifier", selector, value, ...(type && { type }), ...(predicate && { predicate }) });

function source(id, level, rules = [], duration = { value: 10, unit: "minutes", expiry: "turn-start" }) {
  return {
    _id: id, type: "effect", name: "Локализованный эффект",
    system: {
      level: { value: level }, rules: [...rules, custom], duration,
      description: { value: "<p>Мой текст.</p>" }
    },
  };
}

const save = (selector, value) => flat(selector, value, "item");
function changedRules(item) {
  const update = mutagenParityUpdate(item, item._id);
  assert.ok(update, item._id);
  assert.deepEqual(item.system.rules.at(-1), custom);
  const rules = update["system.rules"];
  assert.ok(rules.some(rule => rule.option === custom.option));
  return rules;
}

test("Capacitor chooses one energy, receives matching resistance, and only the other three are weaknesses", () => {
  const item = source("e4affc0be5c3599f", 11);
  const rules = changedRules(item);
  const choice = rules.find(rule => rule.key === "ChoiceSet");
  const options = ["acid", "cold", "electricity", "fire"];
  assert.deepEqual(choice.choices.map(entry => entry.value), options);
  assert.equal(rules.find(rule => rule.key === "Resistance").value, 15);
  assert.deepEqual(rules.filter(rule => rule.key === "Weakness").map(rule => [rule.type, rule.value]), options.map(type => [type, 5]));
  const damage = rules.find(rule => rule.key === "DamageDice");
  assert.equal(damage.dieSize, "d6");
  assert.equal(damage.diceNumber, 1);
  assert.ok(damage.predicate.some(entry => entry.not === "item:trait:unarmed"));
  assert.equal(damage.damageType, rules.find(rule => rule.key === "Resistance").type);
});

test("Scale-Shed expires its healing and Reflex penalty after one minute and improves recovery only for bleeding", () => {
  const item = source("e756b9fe58bf7cb5", 9,
    [flat("reflex", -2), { key: "FastHealing", value: 2 }],
    { value: 24, unit: "hours", expiry: "turn-start" });
  const update = mutagenParityUpdate(item, item._id);
  assert.equal(update["system.duration.value"], 1);
  assert.equal(update["system.duration.unit"], "minutes");
  const recovery = update["system.rules"].find(rule => rule.key === "AdjustDegreeOfSuccess");
  assert.equal(recovery.selector, "pd-recovery-check");
  assert.deepEqual(recovery.predicate, ["item:damage:type:bleed"]);
  assert.equal(recovery.adjustment.criticalFailure, "to-success");
  assert.equal(recovery.adjustment.failure, "to-success");
});

test("TremorSense and Panopticon grant working SF2e senses without globally increasing Perception", () => {
  const tremor = changedRules(source("e36fe4a0e431e33d", 9));
  assert.deepEqual(tremor.filter(rule => rule.key === "Sense").map(rule => [rule.selector, rule.acuity, rule.range]),
    [["echolocation", "precise", 40], ["tremorsense", "imprecise", 60]]);
  assert.equal(tremor.find(rule => rule.key === "GrantItem").uuid,
    "Compendium.sf2e.conditions.Item.XgEqL1kFApUbl5Z2");
  assert.ok(tremor.find(rule => rule.selector === "perception").predicate?.length);
  const sight = changedRules(source("e66cf03ef381fcfd", 9));
  assert.ok(sight.some(rule => rule.key === "Sense" && rule.selector === "low-light-vision"));
  assert.equal(sight.find(rule => rule.path === "system.attributes.flanking.flankable").value, false);
  assert.ok(sight.find(rule => rule.selector === "perception").predicate?.length);
});

test("FlexJoint bonuses apply to the advertised moves and the damage penalty scales per die", () => {
  const legacy = flat("acrobatics", 1, "item",
    [{ or: ["action:balance", "action:tumble-through", "action:maneuver-in-flight"] }]);
  const rules = changedRules(source("e4f0af289e8f5fb8", 1, [legacy]));
  assert.deepEqual(rules.find(rule => rule.selector === "acrobatics").predicate,
    [{ or: ["action:escape", "action:squeeze", "action:tumble-through"] }]);
  assert.equal(rules.find(rule => rule.path === "system.attributes.reach.base").value, 5);
  assert.equal(rules.find(rule => rule.selector === "strike-damage").value, "-@weapon.system.damage.dice");
});

test("Quicksilver fresh use costs twice its CPEL item level and old copies do not receive a retroactive HP change", () => {
  const item = source("eed5a7d089905f92", 17);
  const rules = changedRules(item);
  assert.deepEqual(rules.find(rule => rule.key === "LoseHitPoints"), {
    key: "LoseHitPoints", recoverable: false, value: 34,
  });
  assert.equal(mutagenParityUpdate(item, item._id, { existingActorEffect: true }), null);
});

test("Duplex keeps skill-only selectors and protects from flanking", () => {
  const rules = changedRules(source("e60c769a2eec95f6", 9, [save(["int-based", "wis-based", "perception"], 3)]));
  const skill = rules.find(rule => rule.type === "item");
  assert.deepEqual(skill.selector, ["int-skill-check", "wis-skill-check"]);
  assert.ok(rules.some(rule => rule.path === "system.attributes.flanking.flankable" && rule.value === false));
});

test("Base and greater Hemofury check the same eligible saves, with improved degrees at the proper tiers", () => {
  const old = (bonus) => flat(["fortitude", "reflex"], bonus, "item",
    [{ or: ["item:trait:disease", "item:trait:poison"] }]);
  const tactical = changedRules(source("e60bf0c8a963f9a1", 1, [save(["fortitude", "reflex"], 1), old(2)]));
  assert.ok(tactical.find(rule => rule.value === 2).predicate[0].or.includes("inflicts:fatigued"));
  assert.ok(!tactical.some(rule => rule.key === "AdjustDegreeOfSuccess"));
  const major = changedRules(source("ea1fd7beb2e6b406", 17, [save(["fortitude", "reflex"], 4), old(5)]));
  assert.ok(!major.some(rule => rule.key === "FlatModifier" && rule.value === 5));
  const degree = major.find(rule => rule.key === "AdjustDegreeOfSuccess" && rule.selector === "saving-throw");
  assert.deepEqual(degree.adjustment, { success: "one-degree-better", criticalFailure: "one-degree-better" });
});

test("Mutagen parity preserves homebrew rules and edited duration, and repeat runs are idempotent", () => {
  const item = source("e756b9fe58bf7cb5", 9, [flat("reflex", -2)], { value: 5, unit: "minutes" });
  const update = mutagenParityUpdate(item, item._id);
  assert.ok(update);
  assert.ok(!Object.hasOwn(update, "system.duration.unit"));
  assert.equal(item.system.description.value, "<p>Мой текст.</p>");
  const upgraded = { ...item, system: { ...item.system, rules: update["system.rules"] } };
  assert.equal(mutagenParityUpdate(upgraded, item._id), null);
  assert.equal(mutagenParityUpdate(item, "foreign"), null);
});


test("Preyline guards its temporary dodge and gives the attack bonus only to animal or beast attackers", () => {
  const speed = flat("all-speeds", 10, "status");
  const rules = changedRules(source("e09e1f7b792f297d", 1, [speed]));
  assert.ok(rules.some(rule => rule.selector === "all-speeds" && rule.value === 10));
  const toggle = rules.find(rule => rule.option === "cpel-preyline-timely-dodge");
  assert.equal(toggle.value, false);
  const ac = rules.find(rule => rule.selector === "ac");
  assert.deepEqual(ac.predicate, [toggle.option]);
  const ephemeral = rules.find(rule => rule.key === "EphemeralEffect");
  assert.equal(ephemeral.affects, "origin");
  assert.deepEqual(ephemeral.selectors, ["attack-roll"]);
  assert.deepEqual(ephemeral.predicate, [{ or: ["origin:trait:animal", "origin:trait:beast"] }]);
  assert.equal(ephemeral.uuid, "Compendium.cyberpunk-equipment-library.gear.Item.cpelPreyline1649");
  assert.ok(!rules.some(rule => rule.key === "FlatModifier" && rule.selector === "attack-roll"));
});

test("Existing v1.6.16 repairs preserve new conditional senses and skill-only Duplex rules", () => {
  for (const [id, level, oldRules] of [
    ["e36fe4a0e431e33d", 9, []],
    ["e66cf03ef381fcfd", 9, []],
    ["e60c769a2eec95f6", 9, [save(["int-based", "wis-based", "perception"], 3)]],
  ]) {
    const item = source(id, level, oldRules);
    const rules = changedRules(item);
    const upgraded = { ...item, system: { ...item.system, rules } };
    assert.deepEqual(patchMutagenEffect1616(upgraded), upgraded);
  }
});

test("A player's current Panopticon or TremorSense switch survives migration without duplicate controls", () => {
  for (const id of ["e36fe4a0e431e33d", "e66cf03ef381fcfd"]) {
    const item = source(id, 9);
    const rules = changedRules(item);
    const toggle = rules.find(rule => rule.key === "RollOption" && rule.toggleable);
    toggle.value = true;
    const upgraded = { ...item, system: { ...item.system, rules } };
    assert.equal(mutagenParityUpdate(upgraded, item._id), null);
  }
});
