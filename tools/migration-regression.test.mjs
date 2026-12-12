import assert from 'node:assert/strict';
import test from 'node:test';
import { patch1580Source } from '../scripts/content-migration-1580.mjs';
import { patch1581Source } from '../scripts/content-migration-1581.mjs';
import { patch1582Source } from '../scripts/content-migration-1582.mjs';
import { patch1585Source } from '../scripts/content-migration-1585.mjs';
import { patch1586Source } from '../scripts/content-migration-1586.mjs';
import { patch1614Source } from '../scripts/content-migration-1614.mjs';
import { catalogItemUpdate1646 } from '../scripts/catalog-item-corrections-1646.mjs';
import { installPairedSkillImplantLimit, installPairedSkillStackGuard, preparePairedSkillImplant } from '../scripts/paired-skill-implants.mjs';

const IMPLANTS = 'Compendium.cyberpunk-equipment-library.implants.Item.';
const WEAPONS = 'Compendium.cyberpunk-equipment-library.weapons.Item.';
const JACK = 'QPg6woP3GOcLCSYj';
const ROCKLIN = '5qUXt6895sLJBFj6';
const TITAN = 'ApxTitanStr1583A';
const CUSTOM_RULE = { key: 'FlatModifier', selector: 'acrobatics', type: 'item', value: 13 };
const CUSTOM_TEXT = '<p>Моё описание.</p>';

const REMASTER = 'cyberpunk-remaster';
const CRAFTING_I = '081fdcbd108b101d';
const CRAFTING_II = '9f76546d3dc42d88';
const LIMB = '6SWUJNI8WHy14YXz';

function craftingModule(sourceId, id, parentId, installed = true) {
  const item = copy(IMPLANTS + sourceId, 'Микроманипулятор');
  item.id = id;
  item.flags = { [REMASTER]: { installed, parentId, exclusiveFamily: 'skill-crafting-arms' } };
  return item;
}

test('paired implants migrate surgically and the reinforced limb has zero slot cost', () => {
  const item = craftingModule(CRAFTING_I, 'first', 'base');
  const changes = catalogItemUpdate1646(item);
  assert.equal(changes[`flags.${REMASTER}.exclusiveFamily`], '');
  assert.equal(changes['system.rules'][0], item.system.rules[0]);
  assert.match(changes['system.description.value'], /Моё описание.*Сопряжение/u);
  assert.deepEqual(changes['system.rules'][1], {
    key: 'FlatModifier', selector: 'crafting', type: 'circumstance', value: 1,
    slug: 'cpel-paired-skill-crafting', label: 'Сопряжение — Микроманипулятор',
  });
  item.system.rules = changes['system.rules'];
  item.system.description.value = changes['system.description.value'];
  item.flags[REMASTER].exclusiveFamily = '';
  assert.equal(catalogItemUpdate1646(item), null);
  item._stats.compendiumSource = 'Compendium.other.implants.Item.' + CRAFTING_I;
  assert.equal(catalogItemUpdate1646(item), null);

  const limb = copy(IMPLANTS + LIMB, 'Обновлённая усиленная киберконечность');
  limb.flags = { [REMASTER]: { slotsUsed: 1, parentId: 'base', installed: true } };
  limb.system.description.value += '<p><strong>Слоты:</strong> 1</p>';
  assert.deepEqual(catalogItemUpdate1646(limb), {
    [`flags.${REMASTER}.slotsUsed`]: 0,
    'system.description.value': CUSTOM_TEXT + '<p><strong>Слоты:</strong> 0</p>',
  });
});

test('pairing requires two mounted modules, supports mixed grades and caps installations per series', () => {
  class CyberwareTab {
    static isInstalled = item => item.flags?.[REMASTER]?.installed === true;
    static getImplantType = item => item.implantType;
    static getFlag = (item, key) => item.flags?.[REMASTER]?.[key];
    static installationValidation = (_actor, item) => item.nativeError ?? null;
  }
  const base = { id: 'base', implantType: 'base', flags: { [REMASTER]: { installed: true } } };
  const first = craftingModule(CRAFTING_I, 'first', base.id);
  const second = craftingModule(CRAFTING_II, 'second', base.id, false);
  const third = craftingModule(CRAFTING_I, 'third', null, false);
  const actor = { items: [base, first, second, third] };
  first.actor = actor;
  first.system.rules = catalogItemUpdate1646(first)['system.rules'];
  const prepare = () => preparePairedSkillImplant(first, CyberwareTab, () => first.system.rules.at(-1));
  assert.equal(prepare().ignored, true);
  assert.equal(first.system.rules.at(-1).ignored, undefined);

  installPairedSkillImplantLimit(CyberwareTab);
  assert.equal(CyberwareTab.installationValidation(actor, second), null);
  second.flags[REMASTER].installed = true;
  assert.equal(prepare().ignored, undefined);
  assert.match(CyberwareTab.installationValidation(actor, third), /два модуля/u);
  assert.equal(CyberwareTab.installationValidation(actor, first), null);
  assert.equal(CyberwareTab.installationValidation(actor, { ...third, nativeError: 'slot error' }), 'slot error');
  assert.equal(CyberwareTab.installationValidation(actor, copy('Compendium.other.implants.Item.' + CRAFTING_I, third.name)), null);

  second.flags[REMASTER].parentId = 'missing';
  assert.equal(prepare().ignored, true);
  second.flags[REMASTER].parentId = base.id;
  base.flags[REMASTER].installed = false;
  assert.equal(prepare().ignored, true);
});

test('SF2e keeps copies of paired implants as separate items when stacking inventory', () => {
  class Equipment {
    isStackableWith(item) { return this.name === item.name; }
  }
  installPairedSkillStackGuard(Equipment);
  const construct = source => Object.assign(new Equipment(), source);
  const paired = construct(craftingModule(CRAFTING_I, 'first', 'base'));
  const other = construct(copy('Compendium.other.implants.Item.' + CRAFTING_I, paired.name));
  assert.equal(paired.isStackableWith(paired), false);
  assert.equal(paired.isStackableWith(other), false);
  assert.equal(other.isStackableWith(paired), false);
  assert.equal(other.isStackableWith(other), true);
});

function copy(origin, name, type = 'equipment') {
  return {
    name, type, _id: 'local-document', _stats: { compendiumSource: origin },
    system: { description: { value: CUSTOM_TEXT }, rules: [structuredClone(CUSTOM_RULE)] },
  };
}

function apply(patches, source) {
  return patches.reduce((current, patch) => patch(current).source, structuredClone(source));
}

test('same-name homebrew and foreign implants retain their edited rules and description', () => {
  for (const origin of [undefined, `Compendium.other.homebrew.Item.${JACK}`, IMPLANTS + JACK]) {
    const jack = copy(origin, 'Силовая муфта «Домкрат»');
    assert.deepEqual(apply([patch1580Source, patch1581Source, patch1582Source], jack), jack);
  }
  for (const [id, name, patch] of [
    [ROCKLIN, 'Быстрые пальцы Rocklin Augmentics', patch1581Source],
    [TITAN, 'Миофибриллярный узел «Титан»', patch1585Source],
  ]) {
    const foreign = copy(`Compendium.other.homebrew.Item.${id}`, name);
    foreign.flags = { core: { sourceId: IMPLANTS + id } };
    assert.deepEqual(apply([patch], foreign), foreign);
  }
});

test('stock-only pairing upgrades an older «Аргус» modifier and keeps its custom additions', () => {
  const argus = copy(IMPLANTS + '9ZZm9SOs1ji7bFiR', 'Окуломодуль «Аргус»');
  const predicate = ['action:seek', 'item:trait:visual'];
  argus.system.rules.unshift({ key: 'FlatModifier', selector: 'perception', type: 'circumstance', value: 1, predicate });
  const fixed = apply([patch1580Source, patch1582Source], argus);
  const [mode, single, paired, custom] = fixed.system.rules;
  assert.equal(mode.option, 'cpel-pair-9zzm9sos1ji7bfir');
  assert.deepEqual([single.value, single.predicate], [1, [...predicate, `${mode.option}:single`]]);
  assert.deepEqual([paired.value, paired.predicate], [2, [...predicate, `${mode.option}:paired`]]);
  assert.deepEqual(custom, CUSTOM_RULE);
  assert.equal(fixed.system.description.value, CUSTOM_TEXT);
  assert.deepEqual(apply([patch1580Source, patch1582Source], fixed), fixed);
});

test('an older stock Titan receives its signature activation without replacing custom rules or prose', () => {
  const titan = copy(IMPLANTS + TITAN, 'Миофибриллярный узел «Титан»');
  titan.system.apex = { attribute: 'str' };
  titan.system.rules.unshift({ key: 'FlatModifier', selector: 'athletics', type: 'item', value: 3 });
  titan.flags = { 'cyberpunk-remaster': { cpel1583Generated: true, apexAttribute: 'str' } };
  const fixed = apply([patch1585Source], titan);
  assert.deepEqual(fixed.system.rules, [CUSTOM_RULE]);
  assert.ok(fixed.system.description.value.startsWith(CUSTOM_TEXT));
  assert.equal(fixed.flags['cyberpunk-implant-creator'].activation.name, 'TITAN LOCK');
  assert.deepEqual(apply([patch1585Source], fixed), fixed);

  titan.flags['cyberpunk-implant-creator'] = { activation: { name: 'Моя активация', effectRules: [CUSTOM_RULE] } };
  assert.deepEqual(apply([patch1585Source], titan), titan);
});

const rocklinMode = label => ({
  key: 'RollOption', domain: 'all', option: 'quick-fingers-mode', label,
  suboptions: [{ label: '1 кисть', value: 'single' }, { label: '2 кисти', value: 'paired' }],
  toggleable: true, value: true, alwaysActive: true, selection: 'paired',
});
const rocklinSkills = ['thievery', 'medicine', 'crafting'];
const rocklinBonus = (selector, value, mode, label) => ({
  key: 'FlatModifier', selector, value, type: 'status', predicate: [`quick-fingers-mode:${mode}`],
  ...(label ? { label } : {}),
});
const currentRocklinRules = () => [
  rocklinMode('Сопряжение — Быстрые пальцы Rocklin Augmentics'),
  ...rocklinSkills.flatMap(selector => [
    rocklinBonus(selector, 1, 'single', 'Быстрые пальцы — моторная точность — 1'),
    rocklinBonus(selector, 2, 'paired', 'Быстрые пальцы — моторная точность — 2'),
  ]),
];

test('Rocklin stock imports preserve both pairing bonuses, toggle selection and edits', () => {
  const rocklin = copy(IMPLANTS + ROCKLIN, 'Быстрые пальцы Rocklin Augmentics');
  rocklin.system.rules.unshift(...currentRocklinRules());
  assert.deepEqual(apply([patch1580Source, patch1581Source, patch1582Source], rocklin), rocklin);
});

test('previously regressed Rocklin copies regain stock bonuses and retain custom rules', () => {
  const rocklin = copy(IMPLANTS + ROCKLIN, 'Быстрые пальцы Rocklin Augmentics');
  rocklin.system.rules.unshift(rocklinMode('Сопряжение «Быстрых пальцев»'),
    ...rocklinSkills.map(selector => rocklinBonus(selector, 1, 'paired')));
  const patches = [patch1580Source, patch1581Source, patch1582Source];
  const fixed = apply(patches, rocklin);
  assert.deepEqual(fixed.system.rules, [...currentRocklinRules(), CUSTOM_RULE]);
  assert.equal(fixed.system.description.value, CUSTOM_TEXT);
  assert.deepEqual(apply(patches, fixed), fixed);
});

const ammoRule = type => ({ key: 'FlatModifier', type, value: 2, hideIfDisabled: false, selector: ['class'] });
const ammoNote = type => ({
  key: 'Note', selector: '{item|_id}-attack', title: 'Высокоскоростной боеприпас',
  text: `Высокоскоростные боеприпасы дают +2 бонус ${type} к КС класса.`,
});

test('both high-velocity ammo types keep one stock status modifier through import and migration', () => {
  for (const [id, name] of [['eH7e04uOAUExwAC7', 'Пистолетные'], ['sElAPO3dTELHSvdT', 'Винтовочные']]) {
    for (const types of [['status'], ['circumstance'], ['status', 'circumstance'], ['status', 'status']]) {
      const ammo = copy(WEAPONS + id, `${name} патроны: Высокоскоростные`, 'ammo');
      const customClassRule = { ...ammoRule('circumstance'), predicate: ['custom:enabled'] };
      ammo.system.rules = [ammoNote(types.includes('circumstance') ? 'обстоятельства' : 'состояния'),
        ...types.map(ammoRule), customClassRule, CUSTOM_RULE];
      const fixed = apply([patch1586Source, patch1614Source, patch1586Source], ammo);
      assert.deepEqual(fixed.system.rules, [ammoNote('состояния'), ammoRule('status'), customClassRule, CUSTOM_RULE]);
      assert.equal(fixed.system.description.value, CUSTOM_TEXT);
      assert.deepEqual(apply([patch1586Source, patch1614Source], fixed), fixed);
    }
  }
});
