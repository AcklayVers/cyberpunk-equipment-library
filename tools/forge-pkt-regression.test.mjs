import assert from "node:assert/strict";
import test from "node:test";
import { buildCatalog } from "../neon-forge/forge/catalog.mjs";
import { buildLoadout, loadoutPreview } from "../neon-forge/forge/loadout.mjs";
import { normalizeForgeForm, resolvePreset } from "../neon-forge/forge/presets.mjs";
import { CyberwareTab } from "../neon-forge/sheets/CyberwareTab.js";

const library = "cyberpunk-equipment-library";
const remaster = "cyberpunk-remaster";
const libraryItems = `${library}.implants`;
const remasterItems = `${remaster}.cyberpunk-items`;
const remasterJournals = `${remaster}.cyberpunk-journals`;

function item(id, name, level, flags, pack = remasterItems) {
  return { id, name, type: "equipment", pack, flags: { [remaster]: flags }, system: { level: { value: level } } };
}

const body = item("uvmhsMeuPT9EsaH8", "Полная Конверсия Тела [Серийная]", 8, { pktBody: true });
const biosystem = item("6c783bac61d56c63", "Биосистема", 1, { pktBiosystem: true }, libraryItems);

function mockWorld(t, { libraryDocuments = [biosystem], remasterDocuments = [body], models = [] } = {}) {
  const previous = globalThis.game;
  const itemPack = (collection, documents) => ({
    collection,
    documentName: "Item",
    getIndex: async () => documents,
    getDocument: async (id) => documents.find((document) => document.id === id),
  });
  globalThis.game = {
    packs: new Map([
      [libraryItems, itemPack(libraryItems, libraryDocuments)],
      [remasterItems, itemPack(remasterItems, remasterDocuments)],
      [remasterJournals, {
        collection: remasterJournals,
        documentName: "JournalEntry",
        getDocuments: async () => [{ pages: models.map((pktModel) => ({ flags: { [remaster]: { pktModel } } })) }],
      }],
    ]),
  };
  CyberwareTab.clearPktContentCache();
  t.after(() => {
    globalThis.game = previous;
    CyberwareTab.clearPktContentCache();
  });
}

function operative(documents, options = {}) {
  const id = "pkt-operative";
  return buildLoadout({
    catalog: buildCatalog(documents),
    form: normalizeForgeForm({ preset: id, level: 20, weaponId: "none", includeConsumables: false, ...options }),
    preset: { id, ...resolvePreset(id) },
    role: { id: "pkt" },
    random: () => 0,
  });
}

test("the PKT catalog includes the published Remaster corps without a model journal", async (t) => {
  mockWorld(t);
  const { models, bodies } = await CyberwareTab.loadPktContent();
  assert.deepEqual(models, []);
  assert.deepEqual(bodies.map(({ itemId }) => itemId), [body.id]);
});

test("the operative uses only an existing stock corps and Biosystem without a complete model", async (t) => {
  mockWorld(t);
  const loadout = await operative([body, biosystem]);
  assert.equal(loadout.pkt.body.id, body.id);
  assert.equal(loadout.pkt.biosystem.id, biosystem.id);
  assert.deepEqual(loadout.pkt.components, []);
  assert.match(loadoutPreview(loadout).find(({ label }) => label === "ПКТ").value, /Биосистема/);
});

test("the stock fallback respects model selection, level, and eligible stock bodies", async (t) => {
  mockWorld(t);
  await assert.rejects(operative([body, biosystem], { pktModelKey: "missing-model" }), /missing-model/);
  await assert.rejects(operative([body, biosystem], { level: 1 }), /уровн/);
  const unique = item("uniquePktBody000", "Особый корпус ПКТ", 8, { pktBody: true });
  await assert.rejects(operative([unique, biosystem]), /не найдены.*корпус/iu);
});

test("explicit Constructor bodies still use their supported installation path", async (t) => {
  mockWorld(t);
  const custom = item("customPktBody000", "Авторский корпус ПКТ", 8, { pktBody: true }, "world");
  delete custom.pack;
  custom.flags["cyberpunk-implant-creator"] = { provider: remaster };
  const loadout = await operative([body, biosystem, custom], { pktModelKey: `creator-pkt:${custom.id}` });
  assert.equal(loadout.pkt.body.id, custom.id);
  assert.equal(loadout.pkt.creatorBodyOnly, true);
});

test("preserves a complete journal model and its fixed unique component", async (t) => {
  const component = item("pktComponent0001", "Уникальный модуль ПКТ", 10, { implantType: "internal", pktOnly: true }, libraryItems);
  const model = { key: "journal-model", name: "Модель из журнала", requiredBodyId: body.id, unique: [{ itemId: component.id }] };
  mockWorld(t, { libraryDocuments: [biosystem, component], models: [model] });
  const loadout = await operative([body, biosystem, component]);
  assert.equal(loadout.pkt.model.key, model.key);
  assert.deepEqual(loadout.pkt.components.map(({ id }) => id), [component.id]);
});
