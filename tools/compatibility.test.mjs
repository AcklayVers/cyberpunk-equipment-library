import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateItemIcons, migrateIconSource } from '../scripts/item-image-migration.mjs';

const QUICKLOCK = 'Compendium.sf2e.equipment.Item.2GvHO9VAUNqY4hUX';
const stockRule = () => ({
  definition: ['item:id:{item|parentItem.id}'],
  key: 'AdjustStrike', mode: 'add', property: 'property-runes', value: 'quickstrike', ignored: false,
});
const fixture = () => ({
  type: 'equipment', name: 'Моё быстрое наведение',
  _stats: { compendiumSource: QUICKLOCK },
  system: { rules: [stockRule(), { key: 'FlatModifier', selector: 'attack', value: 7 }], quantity: 2 },
});

// Exercise the existing init hook: normalization must run before SF2e creates
// rule elements on the first actor preparation, including embedded upgrades.
const events = new Map();
globalThis.Hooks = { once: (event, callback) => events.set(event, callback) };
class Item {
  constructor(source) {
    this._source = structuredClone(source);
    Object.assign(this, structuredClone(source));
  }
  prepareRuleElements() { return structuredClone(this.system.rules); }
  prepareBaseData() {}
}
globalThis.CONFIG = { Item: { documentClass: Item } };
await import('../scripts/sf2e-compat-1535.mjs');
events.get('init')();
delete globalThis.Hooks;
delete globalThis.CONFIG;

test('Fuma activation markup supports Item Activations without an empty trait or passive action', () => {
  for (const [pack, id] of [['gear', '8e86a45a935ccea1'], ['implants', '3ad4485e225e65e5']]) {
    const source = { type: 'equipment', _stats: { compendiumSource: `Compendium.cyberpunk-equipment-library.${pack}.Item.${id}` },
      system: { description: { value: '<p>Описание.</p><p><strong>Активация — Питание:</strong> @Glyph[Action 1] (@Trait[Manipulate]{воздействие})</p><p><strong>Активация — Выдвинуть или убрать клинки:</strong> @Glyph[Free]</p>', gm: 'Заметка ведущего' } },
    };
    const item = new Item(source);
    item.system.description = item._source.system.description;
    item.prepareBaseData();
    const html = item.system.description.value;
    assert.ok(html.includes('<p><strong>Активация—'));
    const blocks = html.split('<p><strong>Активация—').slice(1);
    assert.equal(blocks.length, 2);
    assert.deepEqual(blocks.map(block => block.split('<span class="action-glyph">')[1]?.split('</span>')[0]), ['1', 'f']);
    assert.ok(blocks[0].includes('(manipulate)'));
    assert.ok(html.startsWith('<p>Описание.</p>'));
    assert.equal(item.system.description.gm, source.system.description.gm);
    assert.deepEqual(item._source, source);
    item.prepareBaseData();
    assert.equal(item.system.description.value, html);
  }
});

test('Fuma markup compatibility leaves other items and foreign copies untouched', () => {
  for (const ref of ['Compendium.other.gear.Item.8e86a45a935ccea1', QUICKLOCK, null]) {
    const source = { type: 'equipment', name: 'Fūma Kotarō', _stats: { compendiumSource: ref }, system: { description: { value: '<p><strong>Активация — Клинки:</strong> @Glyph[Free]</p>' } } };
    const item = new Item(source);
    item.prepareBaseData();
    assert.deepEqual(item.system, source.system);
  }
});

test('implant chat controls register the supported HTML render hook without the legacy hook', async () => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, fn) => { const handlers = hooks.get(name) ?? []; handlers.push(fn); hooks.set(name, handlers); }, once() {} };
  try {
    await import('../scripts/implant-expansion-1640.mjs?compatibility-hooks');
    assert.equal(hooks.has('renderChatMessage'), false);
    assert.equal(hooks.get('renderChatMessageHTML')?.length, 2);
    for (const render of hooks.get('renderChatMessageHTML')) assert.doesNotThrow(() => render({}, { querySelectorAll: () => [] }));
  } finally { delete globalThis.Hooks; }
});

test('native Quicklock uses the registered speed rune before first rule preparation', () => {
  const source = fixture(), item = new Item(source);
  item.parentItem = { id: 'weapon-id' };
  const prepared = item.prepareRuleElements();
  assert.equal(prepared[0].value, 'speed');
  assert.deepEqual(prepared[0], { ...source.system.rules[0], value: 'speed' });
  assert.deepEqual(prepared[1], source.system.rules[1]);
  assert.deepEqual(item._source, source);
  assert.equal(item.system.quantity, 2);
  assert.deepEqual(item.prepareRuleElements(), prepared);
});

test('normalizing prepared Quicklock rules never mutates an aliased source array', () => {
  const item = new Item(fixture());
  item.system.rules = item._source.system.rules;
  assert.equal(item.prepareRuleElements()[0].value, 'speed');
  assert.equal(item._source.system.rules[0].value, 'quickstrike');
});

test('standalone and legacy core.sourceId Quicklock copies preserve rule options', () => {
  const source = fixture();
  delete source._stats;
  source.flags = { core: { sourceId: QUICKLOCK } };
  Object.assign(source.system.rules[0], { ignored: true, predicate: ['custom:enabled'], label: 'Мой ярлык' });
  const item = new Item(source);
  assert.deepEqual(item.prepareRuleElements()[0], { ...source.system.rules[0], value: 'speed' });
  assert.deepEqual(item._source, source);
});

test('foreign sources, matching names and other rule types remain untouched', () => {
  for (const ref of [null, 'Compendium.other.items.Item.2GvHO9VAUNqY4hUX']) {
    const source = fixture();
    source._stats.compendiumSource = ref;
    source.img = 'modules/cyberpunk-equipment-library/assets/icons/custom.webp';
    source.system.slug = 'quicklock';
    const item = new Item(source);
    assert.deepEqual(item.prepareRuleElements(), source.system.rules);
  }
  for (const change of [{ key: 'RollOption' }, { property: 'weapon-traits' }, { mode: 'remove' }, { value: 'speed' }]) {
    const source = fixture();
    Object.assign(source.system.rules[0], change);
    assert.deepEqual(new Item(source).prepareRuleElements(), source.system.rules);
  }
});

test('a conflicting foreign compendium reference prevents Quicklock normalization', () => {
  const source = fixture();
  source.flags = { core: { sourceId: 'Compendium.other.items.Item.custom' } };
  assert.deepEqual(new Item(source).prepareRuleElements(), source.system.rules);
});

test('new implant artwork is recognized in portraits, activation icons, effects and origins', async t => {
  t.mock.method(console, 'table', () => {});
  const entries = [
    ['92737e966e1c01e1', 'microgenerator'], ['8f6f4e95aad8d714', 'microgenerator'], ['024a7a965a8099e0', 'microgenerator'],
    ['dde705c4201a2f47', 'bankshot'], ['08f57042d7bd6519', 'bankshot'], ['962144ce0cb184b9', 'bankshot'],
    ['583f630bee13179f', 'self-ice'], ['df314af21bd69d4d', 'self-ice'],
    ['69669661048d0dde', 'shock-n-awe'], ['f62ff5a692cd6958', 'shock-n-awe'],
  ];
  const sources = entries.map(([id, icon]) => {
    const img = `modules/cyberpunk-equipment-library/assets/icons/pictograms-detailed/implant-expansion/${icon}.webp`;
    const origin = { _stats: { compendiumSource: `Compendium.cyberpunk-equipment-library.implants.Item.${id}` }, img };
    return { ...origin, _id: id, type: 'equipment', name: 'Персональное название',
      system: { quantity: 7, rules: [{ key: 'TokenEffectIcon', value: img }] },
      flags: { 'cyberpunk-implant-creator': { activation: { effectImg: img } }, 'pf2e-item-activations': { grantedBy: origin } },
    };
  });
  let writes = 0;
  globalThis.game = { user: { id: 'gm', isGM: true }, actors: [], scenes: [],
    items: sources.map(source => ({ _source: source, async update() { writes++; } })),
  };
  try {
    const result = await migrateItemIcons();
    assert.equal(result.unresolved, 0);
    assert.equal(result.updated, 0);
    assert.equal(result.failed, 0);
    assert.equal(writes, 0);
    for (const source of sources) assert.deepEqual(migrateIconSource(source), source);
  } finally { delete globalThis.game; }
});
