import assert from 'node:assert/strict';
import test from 'node:test';

const moduleId = 'cyberpunk-equipment-library';
const source = id => `Compendium.${moduleId}.weapons.Item.${id}`;
const handIds = ['LZJliKcfKFaioCET', 'O9fWaJihutT2pQGM', 'gee3bab99cfb2e6f', 'g8c2dc55a58facc4'];
const ammoIds = ['g1524Ammo0000003', 'g1524Ammo0000004', 'g1524Ammo0000019', 'g1524Ammo0000011'];
const area = { type: 'burst', value: 10 };
const hooks = new Map();
globalThis.Hooks = { on: (name, handler) => hooks.set(name, handler) };
const { fireGrenade1614, grenadeRemaining, reloadGrenade1614 } = await import('../scripts/grenade-activation-1614.mjs');

const areaMessage = (item, attributes = {}) => ({
  item,
  actor: { getStatistic: slug => slug === 'class' ? { dc: { value: 26, label: 'Class DC' } } : null },
  flags: { sf2e: { context: { type: 'area-fire', area, dc: { value: 28 } } } },
  updateSource(update) {
    for (const [path, value] of Object.entries(update)) {
      const keys = path.split('.');
      const key = keys.pop();
      keys.reduce((object, part) => object[part] ??= {}, this)[key] = value;
    }
  },
  ...attributes,
});

test('native Area Fire cards record the owner’s Class DC for all eight Fortitude grenades', () => {
  const preCreate = hooks.get('preCreateChatMessage');
  assert.equal(typeof preCreate, 'function');
  const handGrenades = handIds.map(id => ({ type: 'weapon', sourceId: source(id) }));
  const launchers = ammoIds.map(id => ({ type: 'weapon', ammo: { type: 'ammo', sourceId: source(id) } }));
  for (const item of [...handGrenades, ...launchers]) {
    const message = areaMessage(item);
    preCreate(message);
    assert.equal(message.flags[moduleId].grenadeFortitude.dc.value, 26);
    assert.equal(message.flags.sf2e.context.dc.value, 26);
    assert.deepEqual(message.flags.sf2e.context.area, area);
  }
  const untouched = [
    areaMessage({ type: 'weapon', ammo: { type: 'ammo', sourceId: source('g1524Ammo0000005') } }),
    areaMessage({ type: 'weapon', _id: handIds[0], sourceId: `Compendium.foreign.weapons.Item.${handIds[0]}` }),
    areaMessage({ type: 'weapon', ammo: { type: 'ammo', sourceId: source(ammoIds[0]), quantity: 0 } }),
    areaMessage({ type: 'weapon', ammo: { type: 'ammo', sourceId: source(ammoIds[0]), system: { uses: { max: 2, value: 0 } } } }),
    areaMessage({ type: 'weapon', sourceId: source(handIds[0]) }, { flags: { sf2e: { context: { type: 'attack-roll' } } } }),
  ];
  for (const message of untouched) {
    preCreate(message);
    assert.equal(message.flags[moduleId], undefined);
  }
});

test('the Area Fire save button rolls Fortitude after launcher ammunition changes', async () => {
  const render = hooks.get('renderChatMessageHTML');
  assert.equal(typeof render, 'function');
  const message = areaMessage({ type: 'weapon', ammo: { type: 'ammo', sourceId: source(ammoIds[0]) } });
  hooks.get('preCreateChatMessage')(message);
  message.item.ammo = { type: 'ammo', sourceId: source('g1524Ammo0000005') };
  const rolled = [];
  const activeToken = { actor: { saves: {
    fortitude: { check: { async roll(options) { rolled.push(options); } } },
    reflex: { check: { async roll() { assert.fail('Native Reflex handler was used'); } } },
  } } };
  globalThis.game = {
    user: { getActiveTokens: () => [activeToken], settings: { showCheckDialogs: false }, isGM: true },
    i18n: { localize: () => 'Fortitude', format(key, { dc, type }) {
      assert.equal(key, 'PF2E.SaveDCLabelBasic');
      return `DC ${dc} basic ${type}`;
    } },
  };
  globalThis.CONFIG = { PF2E: { saves: { fortitude: 'PF2E.SavesFortitude' } } };
  let click;
  let replaced;
  const saveControl = {
    dataset: { action: 'roll-area-save', ownerTitle: 'Native DC' },
    cloneNode: () => ({ dataset: { action: 'roll-area-save', ownerTitle: 'Native DC' }, addEventListener: (_name, handler) => { click = handler; } }),
    replaceWith: node => { replaced = node; },
  };
  const siblingControls = { damage: {}, template: {} };
  render(message, { querySelector(selector) {
    assert.equal(selector, '[data-action="roll-area-save"]');
    return saveControl;
  }, ...siblingControls });
  assert.equal(replaced.dataset.action, undefined);
  assert.equal(replaced.innerHTML, 'DC 26 basic Fortitude');
  await click({ shiftKey: true, ctrlKey: true });
  assert.deepEqual(rolled, [{ skipDialog: false, messageMode: 'gm', dc: { value: 26, label: 'Class DC' }, item: message.item, origin: message.actor }]);
});

function builtInLauncher(charges = 1) {
  return {
    type: 'weapon', _id: 'm9gqXL5NS8Xs0OkC', actor: {},
    flags: { [moduleId]: { grenadeRemaining: charges } }, system: { ammo: { capacity: 2 } },
    async update(change) { this.flags[moduleId].grenadeRemaining = change[`flags.${moduleId}.grenadeRemaining`]; },
  };
}

test('two concurrent shots of the built-in launcher spend its last charge once', async () => {
  const launcher = builtInLauncher();
  let cards = 0;
  const send = async () => { cards++; };
  const shots = await Promise.allSettled([fireGrenade1614(launcher, { send }), fireGrenade1614(launcher, { send })]);
  assert.equal(cards, 1);
  assert.deepEqual(shots.map(shot => shot.status), ['fulfilled', 'rejected']);
  assert.equal(grenadeRemaining(launcher), 0);
});

test('built-in launcher keeps the charge after a failed card and permits a retry', async () => {
  const launcher = builtInLauncher();
  await assert.rejects(fireGrenade1614(launcher, { send: async () => { throw Error('chat failure'); } }), /chat failure/);
  assert.equal(grenadeRemaining(launcher), 1);
  await fireGrenade1614(launcher, { send: async () => {} });
  assert.equal(grenadeRemaining(launcher), 0);
  assert.equal(await reloadGrenade1614(launcher), 2);
});
