import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateItemIcons, migrateIconSource } from '../scripts/item-image-migration.mjs';
import { handleSubstanceConsumptionMessage, shouldAutoApplyConsumable } from '../scripts/substance-auto-effects-1565.mjs';
import { buildSubstanceSources, seedSubstances1555 } from '../scripts/substances-1555.mjs';
import { substance1571UpdateData } from '../scripts/condition-links-1571.mjs';
import { catalogItemUpdate1646 } from '../scripts/catalog-item-corrections-1646.mjs';
import { patch1619Source } from '../scripts/item-corrections-1619.mjs';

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

test('staged drugs wait for their save and ordinary one-effect drugs still auto-apply', () => {
  const drug = description => ({
    type: 'consumable',
    system: { category: 'drug', description: { value: description } },
  });
  assert.equal(shouldAutoApplyConsumable(drug('<p><b>Стадия 1</b>: эффект (1 час)</p>')), false);
  assert.equal(shouldAutoApplyConsumable(drug('<p>Бонус на 1 час.</p>')), true);
  assert.equal(shouldAutoApplyConsumable(drug('<p><b>Stage 1:</b> temporary hit points</p>')), false);
});

test('substance repairs preserve user descriptions and rule elements during startup and explicit seeding', async () => {
  const original = buildSubstanceSources().find(source => source.type === 'consumable');
  const edited = structuredClone(original);
  edited.system.description.value = '<p>Моё описание @Condition[Sickened]{Тошнота}.</p>';
  edited.system.rules = [{ key: 'FlatModifier', selector: 'fortitude', value: 7 }];
  edited.system.quantity = 3;
  const expected = { 'system.description.value': '<p>Моё описание @UUID[Compendium.sf2e.conditions.Item.fesd1n5eVhpCSS18]{Тошнота}.</p>' };
  let saved;
  globalThis.game = {
    user: { id: 'gm', isGM: true }, users: [{ id: 'gm', active: true, isGM: true }],
    items: new Map([[edited._id, { _source: edited, async update(changes) { saved = changes; } }]]),
  };
  try {
    assert.deepEqual(substance1571UpdateData(edited), expected);
    assert.equal((await seedSubstances1555()).updated, 1);
    assert.deepEqual(saved, expected);
  } finally { delete globalThis.game; }
});

test('native SF2e weapon criticals use the actual strike and grant the indexed Deafened condition', async () => {
  let trigger;
  globalThis.Hooks = { on: (_event, callback) => { trigger = callback; } };
  globalThis.game = { user: { id: 'gm', isGM: true }, users: [{ id: 'gm', isGM: true, active: true }] };
  const actor = { name: 'Attacker', level: 7, getStatistic: () => ({ dc: { value: 22 } }) };
  let saved, dc;
  const target = {
    type: 'npc', items: [],
    getStatistic: () => ({ async roll(options) { dc = options.dc.value; return { degreeOfSuccess: 1 }; } }),
    async createEmbeddedDocuments(_type, rows) { [saved] = rows; },
  };
  const item = { type: 'weapon', actor, system: { subitems: [{ _id: 'BGcjVWoPxR31ziWZ' }] } };
  globalThis.fromUuid = async uuid => uuid === 'Actor.target' ? target : null;
  try {
    await import('../scripts/critical-hit-riders.mjs');
    await trigger({
      actor, item,
      flags: { sf2e: { context: { type: 'attack-roll', outcome: 'criticalSuccess', target: { actor: 'Actor.target' } } } },
      async update() {},
    });
    assert.equal(dc, 22);
    assert.equal(saved?.system.rules[0].uuid, 'Compendium.sf2e.conditions.Item.9PR9y0bi4JPKnHPR');
  } finally {
    delete globalThis.fromUuid;
    delete globalThis.game;
    delete globalThis.Hooks;
  }
});

test('class-DC ammo updates the description and attack note without changing custom rules or foreign sources', () => {
  const old = '@Check[fortitude|against:class|showDC:all]{Стойкость против КС класса владельца}';
  const next = '@Check[reflex|against:class|showDC:all]{Рефлекс против КС класса владельца}';
  const custom = { key: 'FlatModifier', selector: 'fortitude', value: 2 };
  const note = { key: 'Note', selector: 'strike-attack-roll', text: old, predicate: ['custom:enabled'] };
  const source = {
    _id: 'different-local-id', type: 'ammo',
    _stats: { compendiumSource: 'Compendium.cyberpunk-equipment-library.weapons.Item.nkusSIvu8AjYRtfT' },
    system: { description: { value: 'Моя заметка ' + old }, rules: [note, custom] },
  };
  assert.deepEqual(catalogItemUpdate1646(source), {
    'system.description.value': 'Моя заметка ' + next,
    'system.rules': [{ ...note, text: next }, custom],
  });
  assert.equal(source.system.rules[0].text, old);
  assert.equal(patch1619Source(source).system.rules[0].text, next);
  source.system.rules[0].text = '@Check[fortitude|dc:15]{Стойкость КС 15}';
  assert.equal(patch1619Source(source).system.rules[0].text, next);
  source._stats.duplicateSource = 'Compendium.other.items.Item.nkusSIvu8AjYRtfT';
  assert.equal(catalogItemUpdate1646(source), null);
});

test('grenades and launcher rounds restore Fortitude against class DC in both migrations', () => {
  const cases = [
    ['weapon', 'LZJliKcfKFaioCET', '@Check[reflex|against:class]{Рефлекс}', '@Check[fortitude|against:class]{Стойкость}'],
    ['ammo', 'g1524Ammo0000003', '@Check[reflex|against:class|showDC:all]{Рефлекс против КС класса владельца}', '@Check[fortitude|against:class|showDC:all]{Стойкость против КС класса владельца}'],
  ];
  const custom = { key: 'Note', text: 'Другая проверка @Check[reflex|dc:17]{Рефлекс}.' };
  for (const [type, id, previous, expected] of cases) {
    const source = {
      _id: 'different-local-id', type,
      _stats: { compendiumSource: `Compendium.cyberpunk-equipment-library.weapons.Item.${id}` },
      system: { description: { value: 'Моя заметка ' + previous }, rules: [{ key: 'Note', text: previous }, custom] },
    };
    const note = { key: 'Note', text: expected };
    assert.deepEqual(catalogItemUpdate1646(source), {
      'system.description.value': 'Моя заметка ' + expected,
      'system.rules': [note, custom],
    });
    source.system.description.value = 'Моя заметка ' + expected;
    source.system.rules[0] = note;
    assert.equal(catalogItemUpdate1646(source), null);
    assert.deepEqual(patch1619Source(source), source);
    if (type === 'ammo') {
      source.system.rules[0] = { key: 'Note', text: previous };
      assert.deepEqual(patch1619Source(source).system.rules[0], note);
      source.system.rules[0] = { key: 'Note', text: '@Check[fortitude|dc:15]{Стойкость КС 15}' };
      assert.deepEqual(patch1619Source(source).system.rules[0], note);
    }
  }
});

test('existing equipment copies use the indexed SF2e handbook anchors', () => {
  const heading = 'Compendium.sf2e.journals.JournalEntry.S55aqwWIzpQRFhcq.JournalEntryPage.';
  const source = {
    type: 'equipment', img: 'modules/cyberpunk-equipment-library/assets/a.webp',
    system: { description: { value: `@UUID[${heading}q2chuQ4Am5puc9Cc#nochnoe-zrenie-i-silьnoe-nochnoe-zrenie]{Ночное зрение} @UUID[${heading}z68vgV2XWhi1KYEP#ukrytie]{Укрытие}` } },
  };
  assert.deepEqual(catalogItemUpdate1646(source), {
    'system.description.value': `@UUID[${heading}q2chuQ4Am5puc9Cc#darkvision-and-greater-darkvision]{Ночное зрение} @UUID[${heading}z68vgV2XWhi1KYEP#cover]{Укрытие}`,
  });
});

test('ported PF2e substance rules replace stock mistakes and keep added house rules', () => {
  const gear = 'Compendium.cyberpunk-equipment-library.gear.Item.';
  const blocker = { key: 'FlatModifier', selector: 'acrobatics', type: 'status', value: 9 };
  const conditions = ['fBnFDH2MTzgFijKf', 'yblD8fOR1J8rDwEQ', 'Yl48xTdMh3aeQYL2'];
  const source = {
    type: 'effect', _stats: { compendiumSource: gear + 'e09f1172bc8068cc' },
    system: {
      rules: [...conditions.map(id => ({
        key: 'GrantItem', uuid: 'Compendium.sf2e.conditions.Item.' + id, inMemoryOnly: true,
      })), blocker],
    },
  };
  const patch = catalogItemUpdate1646(source);
  assert.deepEqual(patch['system.rules'], [
    { key: 'FlatModifier', selector: 'damage', type: 'status', value: 2,
      predicate: ['item:damage:category:physical'] },
    blocker,
  ]);
  source.system.rules = patch['system.rules'];
  assert.equal(catalogItemUpdate1646(source), null);
  source._stats.duplicateSource = 'Compendium.other.effects.Item.e09f1172bc8068cc';
  assert.equal(catalogItemUpdate1646(source), null);
});

test('canceling a replacement effect keeps the previously applied dose', async () => {
  const prefix = 'Compendium.cyberpunk-equipment-library.gear.Item.';
  const dose = prefix + 'old-dose';
  const effect = prefix + 'newEffect';
  const calls = [];
  const actor = {
    items: [{ id: 'activeEffect', type: 'effect', sourceId: effect }],
    async createEmbeddedDocuments() { calls.push('create'); return []; },
    async deleteEmbeddedDocuments() { calls.push('delete'); },
  };
  globalThis.game = { user: { id: 'owner' } };
  globalThis.fromUuid = async uuid => {
    if (uuid === effect) return { type: 'effect', system: { rules: [{ key: 'ChoiceSet' }] } };
    if (uuid === dose) return { type: 'consumable', system: {
      category: 'mutagen', description: { value: `@UUID[${effect}]{Применить эффект}` },
    } };
    return null;
  };
  try {
    const message = { actor, flags: { sf2e: { origin: { type: 'consumable', sourceId: dose } } } };
    assert.equal(await handleSubstanceConsumptionMessage(message, {}, 'owner'), false);
    assert.deepEqual(calls, ['create']);
  } finally {
    delete globalThis.game;
    delete globalThis.fromUuid;
  }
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

test('substances use Remaster Humanity and keep the healing until failed withdrawal is resolved', async () => {
  const once = new Map();
  const on = new Map();
  const mod = 'cyberpunk-equipment-library';
  const remaster = 'cyberpunk-remaster';
  const library = {};
  const changes = [];
  const actor = {
    items: [],
    flags: { [remaster]: { humanity: { current: 24 } } },
    async setFlag(scope, key, value) {
      (this.flags[scope] ??= {})[key] = value;
      changes.push([scope, key, value]);
    },
    async decreaseCondition(slug) { changes.push(['condition', slug]); },
  };
  globalThis.Hooks = { once: (hook, fn) => once.set(hook, fn), on: (hook, fn) => on.set(hook, fn) };
  globalThis.game = {
    user: { id: 'gm' },
    modules: new Map([[mod, library], [remaster, { api: { CyberwareTab: {
      getHumanity: document => ({ current: document.flags[remaster].humanity.current, max: 30 }),
    } } }]]),
  };
  globalThis.Roll = class {
    async evaluate() { this.total = 8; return this; }
    async toMessage() {}
  };
  try {
    await import('../scripts/substances-1555.mjs?humanity-hooks');
    once.get('init')();
    const item = {
      id: 'immunoblockers-dose', parent: actor, type: 'effect',
      flags: { [mod]: { dataPool1555Key: 'immunoblockers', dataPool1555Kind: 'effect' } },
      async setFlag(scope, key, value) {
        const [group, field] = key.split('.');
        if (field) (this.flags[scope][group] ??= {})[field] = value;
        else this.flags[scope][key] = value;
      },
    };
    await on.get('createItem')(item, {}, 'gm');
    assert.deepEqual(changes, [[remaster, 'humanity', { current: 30 }], ['condition', 'frightened']]);
    assert.equal(item.flags[mod].substance1555Runtime.humanityDelta, 6);
    item.flags[mod].substance1555Runtime.restoreOnDelete = true;
    await on.get('deleteItem')?.(item, {}, 'gm');
    assert.equal(actor.flags[remaster].humanity.current, 30);
    assert.equal(changes.length, 2);
  } finally {
    delete globalThis.Hooks;
    delete globalThis.game;
    delete globalThis.Roll;
  }
});

test('implant chat controls use Foundry 14 HTML and context-menu callbacks', async t => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, fn) => { const handlers = hooks.get(name) ?? []; handlers.push(fn); hooks.set(name, handlers); }, once() {} };
  try {
    await import('../scripts/implant-expansion-1640.mjs?compatibility-hooks');
    assert.equal(hooks.has('renderChatMessage'), false);
    assert.equal(hooks.get('renderChatMessageHTML')?.length, 2);
    const root = { querySelectorAll: () => [], get 0() { assert.fail('Expected an HTMLElement directly'); } };
    for (const render of hooks.get('renderChatMessageHTML')) assert.doesNotThrow(() => render({}, root));
    assert.equal(hooks.has('getChatLogEntryContext'), false);

    const mod = 'cyberpunk-equipment-library';
    const script = { uuid: 'ChatMessage.script', flags: { 'sf2e-netrunning': { descriptionSlug: 'quickhack-short-circuit' } } };
    const damage = { flags: { [mod]: { netOrigin1640: script.uuid } } };
    const actor = { flags: { [mod]: { selfIce1640Blocks: [{ message: script.uuid }] } } };
    globalThis.game = {
      messages: new Map([['script', script], ['damage', damage]]),
      user: { getActiveTokens: () => [{ actor }] },
    };
    let forwarded;
    const apply = function (event, target) { forwarded = { event, target, entry: this }; };
    const full = { label: 'PF2E.DamageButton.FullContext', onClick: apply };
    const heal = { label: 'PF2E.DamageButton.HealContext', onClick: apply };
    hooks.get('getChatMessageContextOptions')[0]({}, [full, heal]);
    const event = { type: 'click' };
    const target = { dataset: { messageId: 'damage' } };
    assert.equal(heal.onClick, apply);
    full.onClick(event, target);
    assert.equal(forwarded, undefined);
    actor.flags[mod].selfIce1640Blocks = [];
    full.onClick(event, target);
    assert.deepEqual(forwarded, { event, target, entry: full });

    const callbacks = new Map();
    let originalRolls = 0;
    let emitted;
    const classes = new Set(['sf2e-net-damage']);
    const control = {
      dataset: {},
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      addEventListener: (type, callback) => callbacks.set(type, callback),
      append(marker) { this.marker = marker; },
      ownerDocument: {
        defaultView: { MouseEvent: class {} },
        createElement() { return {}; },
      },
      dispatchEvent() {
        assert.ok(classes.has('sf2e-net-damage'));
        originalRolls++;
        emitted = { flavor: 'Сетевой урон' + (control.marker?.textContent ?? ''),
          flags: { 'sf2e-netrunning': { damageTargetActorUuid: null } },
          updateSource(update) { Object.assign(this, update); },
        };
      },
    };
    globalThis.game.modules = new Map([['sf2e-netrunning', { api: {
      rollDamage() { assert.fail('The ordinary NET damage handler must remain in control'); },
    } }]]);
    globalThis.game.user.targets = new Set();
    const scriptRoot = { querySelectorAll: selector => selector === '.sf2e-net-damage' ? [control] : [] };
    for (const render of hooks.get('renderChatMessageHTML')) render(script, scriptRoot);
    const click = { type: 'click', preventDefault() {}, stopPropagation() {} };
    callbacks.get('click')(click);
    assert.equal(originalRolls, 1);
    for (const create of hooks.get('preCreateChatMessage')) create(emitted);
    assert.equal(emitted.flavor, 'Сетевой урон');
    assert.equal(emitted[`flags.${mod}.netOrigin1640`], script.uuid);
    globalThis.game.user.targets.add({ actor });
    actor.flags[mod].selfIce1640Blocks = [{ message: script.uuid }];
    callbacks.get('click')(click);
    assert.equal(originalRolls, 1);
  } finally {
    delete globalThis.Hooks;
    delete globalThis.game;
  }
});

test('uninstalling and detaching implants emits native deletion operators for just the obsolete flags', async () => {
  const { CyberwareTab } = await import('../neon-forge/sheets/CyberwareTab.js');
  const { HOST_MODULE_ID } = await import('../neon-forge/runtime/cyberware-schema.mjs');
  class ForcedDeletion {}
  globalThis.foundry = { data: { operators: { ForcedDeletion } } };
  try {
    const item = {
      id: 'child', actor: {}, type: 'equipment', system: {},
      flags: { [HOST_MODULE_ID]: {
        parentId: 'base', previousCarryState: { carryType: 'held', handsHeld: 1, inSlot: true },
        custom: 'retained',
      } },
    };
    const uninstall = CyberwareTab.installationUpdate(item, false);
    assert.ok(uninstall[`flags.${HOST_MODULE_ID}.parentId`] instanceof ForcedDeletion);
    assert.ok(uninstall[`flags.${HOST_MODULE_ID}.previousCarryState`] instanceof ForcedDeletion);
    assert.equal(uninstall[`flags.${HOST_MODULE_ID}.installed`], false);
    assert.equal(uninstall['system.equipped.carryType'], 'held');
    assert.equal(uninstall['system.equipped.handsHeld'], 1);
    assert.equal(uninstall['system.equipped.inSlot'], true);
    assert.deepEqual(CyberwareTab.moduleDetachUpdates({ items: [item, { id: 'unrelated' }] }, 'base'), [
      { _id: 'child', [`flags.${HOST_MODULE_ID}.parentId`]: new ForcedDeletion() },
    ]);
    assert.equal(item.flags[HOST_MODULE_ID].custom, 'retained');
  } finally { delete globalThis.foundry; }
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
