import assert from "node:assert/strict";
import test from "node:test";
import { sf2eSubstanceParityUpdate, shouldAutoApplySf2eSubstance } from "../scripts/sf2e-substance-parity.mjs";

const LIBRARY = "Compendium.cyberpunk-equipment-library.gear.Item.";
const SYSTEM = "Compendium.sf2e.equipment-effects.Item.";
const ICON = { key: "TokenEffectIcon", value: "systems/sf2e/icons/equipment/other/syringe.webp" };
const CUSTOM_RULE = { key: "FlatModifier", selector: "acrobatics", value: 2, type: "status" };
const CONVERSION = "flags.cyberpunk-equipment-library.substanceConversion";

test("each Sharpshooter and Deadeye effect reduces only ranged Strike cover by its own tier", () => {
  for (const [id, reduction] of [
    ["e6918ae76aa5afce", 1], ["effc91bf12d591d2", 2], ["e59968f87969ce8b", 1], ["e2955e627d974733", 2],
  ]) {
    const source = { type: "effect", system: { rules: [{ ...ICON }, { ...CUSTOM_RULE }] } };
    const path = "flags.system.sharpshooterSerum.coverReduction";
    const update = sf2eSubstanceParityUpdate(source, id);
    const rules = update["system.rules"];
    assert.deepEqual(rules.slice(0, 2), [ICON, CUSTOM_RULE]);
    assert.equal(rules.find(rule => rule.key === "ActiveEffectLike" && rule.path === path).value, reduction);
    const ephemeral = rules.find(rule => rule.key === "EphemeralEffect");
    assert.equal(ephemeral.affects, "target");
    assert.deepEqual(ephemeral.selectors, ["ranged-strike-attack-roll"]);
    assert.equal(ephemeral.uuid, SYSTEM + "DL7GOlVLthV6HJpb");
    assert.equal(sf2eSubstanceParityUpdate({ type: "effect", system: { rules } }, id), null);
  }
});

test("Commando grants rolled temporary HP and a typed bonus to all speeds", () => {
  for (const id of ["e279f10733be5310", "ec1e1f80258a879b"]) {
    const update = sf2eSubstanceParityUpdate({ type: "effect", system: { rules: [ICON] } }, id);
    assert.equal(update["system.badge"].value, "1d10+5");
    assert.equal(update["system.badge"].evaluate, true);
    assert.deepEqual(update["system.rules"].slice(1), [
      { key: "TempHP", value: "@item.badge.value" },
      { key: "FlatModifier", selector: "all-speeds", type: "item", value: 5 },
    ]);
  }
});

test("Infiltrator bonus distinguishes Sneak and Disable a Device from unrelated skill actions", () => {
  const update = sf2eSubstanceParityUpdate({ type: "effect", system: { rules: [ICON] } }, "e3d343d8611db0f7");
  assert.deepEqual(update["system.rules"].at(-1), {
    key: "FlatModifier", predicate: [{ or: ["action:sneak", "action:disable-a-device"] }],
    selector: "skill-check", type: "item", value: 1,
  });
});

test("Machine Mind retains mental resistance, grants conditional saves, and adds electricity weakness", () => {
  for (const [id, bonus, iwr] of [
    ["e22c3ceb702957e2", 1, 5], ["e1612cddcc49ef11", 2, 10], ["e8d3f452c6b5315f", 3, 15],
  ]) {
    const resistance = { key: "Resistance", type: "mental", value: iwr };
    const rules = [resistance, CUSTOM_RULE];
    const source = { type: "effect", system: { rules } };
    const update = sf2eSubstanceParityUpdate(source, id);
    assert.deepEqual(update["system.rules"], [
      ...rules,
      { key: "FlatModifier", selector: "saving-throw", type: "item", value: bonus, predicate: ["item:trait:mental"] },
      { key: "Weakness", type: "electricity", value: iwr },
    ]);
    const customWeakness = { key: "Weakness", type: ["electricity"], value: 20 };
    assert.deepEqual(sf2eSubstanceParityUpdate({
      type: "effect", system: { rules: [...update["system.rules"].slice(0, -1), customWeakness] },
    }, id), null);
  }
});

test("personal other-category serums opt into auto-apply while generic and targeted medical items do not", () => {
  for (const id of ["O2N4LHY1XF5Kxnfl", "Z7YxFgcDnhlpyDUp", "UsSses8EzI5Hx5SJ", "dWsS0ALBGw1V9fCW",
    "nJYIVq4YK8PGetsh", "s15449200c7eb5b0", "s15448b82da63fd6", "s420dc3435e62ad8",
    "s4c4265f7a85b92e", "s2dd15a09ac2699c", "s367468f7f005ce0"]) {
    assert.equal(shouldAutoApplySf2eSubstance({
      type: "consumable", id: "copy-in-actor", _stats: { compendiumSource: LIBRARY + id },
      system: { category: "other" },
    }), true);
  }
  for (const id of ["s1544e5a51c5e140", "s8dc546255f14b93", "unrelated"]) {
    assert.equal(shouldAutoApplySf2eSubstance({
      type: "consumable", sourceId: LIBRARY + id, system: { category: "other", traits: { value: ["serum"] } },
    }), false);
  }
});

test("duplicate native effect link is removed only when local effect remains", () => {
  const native = "<p>@UUID[" + SYSTEM + "UB0yKVxoS0EBXyCO]</p>";
  const local = "<p>@UUID[" + LIBRARY + "effc91bf12d591d2]{Применить эффект}</p>";
  const source = { type: "consumable", system: {
    category: "other", traits: { value: ["consumable", "custom"] },
    description: { value: "<p>Редакторская заметка.</p>" + native + local },
  } };
  assert.deepEqual(sf2eSubstanceParityUpdate(source, "Z7YxFgcDnhlpyDUp"), {
    "system.traits.value": ["consumable", "custom", "serum"],
    "system.description.value": "<p>Редакторская заметка.</p>" + local,
  });
  source.system.description.value = native;
  assert.equal(sf2eSubstanceParityUpdate(source, "Z7YxFgcDnhlpyDUp")["system.description.value"], undefined);
});

test("medpatch Use has a typed native heal and retains custom healing formula overrides", () => {
  for (const [id, formula] of [
    ["s1544e5a51c5e140", "1d6"], ["s1544e2b3ce86727", "3d6+6"], ["s15446c4c102b35f", "5d6+12"],
    ["s1544f3f9d9edd11", "7d6+18"], ["s15448cbbbe7b921", "8d6+21"], ["s15441ca3b6418b8", "10d6+27"],
  ]) {
    const source = {
      type: "consumable",
      system: { category: "other", damage: null, description: { value: "<p>@Damage[(" + formula + ")[healing]]</p>" } },
    };
    assert.deepEqual(sf2eSubstanceParityUpdate(source, id), {
      "system.damage": { formula, kind: "healing", type: "untyped" },
    });
    source.system.damage = { formula: "1d4", kind: "healing", type: "untyped" };
    assert.equal(sf2eSubstanceParityUpdate(source, id), null);
  }
});

test("conversion provenance names actual SF2e source and keeps unrelated conversion flags", () => {
  const source = {
    type: "consumable",
    system: { category: "elixir" },
    flags: { "cyberpunk-equipment-library": {
      substanceConversion: {
        source_system: "pf2e", source_name: "Commando Serum",
        source_path: "packs/pf2e/equipment/commando-serum.json", custom: true,
      },
    } },
  };
  assert.deepEqual(sf2eSubstanceParityUpdate(source, "s5615ecc14a7e63c"), {
    [CONVERSION + ".source_system"]: "sf2e",
    [CONVERSION + ".source_path"]: "packs/sf2e/equipment/medical-items/commando-serum.json",
  });
});
