import { legacyLibraryItemId } from './legacy-migration-source.mjs';

const REMASTER = 'cyberpunk-remaster';
const REINFORCED_LIMB = '6SWUJNI8WHy14YXz';
const PAIR_SIZE = 2;
const LIMIT_PATCH = Symbol('paired skill implant limit');
const STACK_PATCH = Symbol('paired skill implant stack guard');

const SERIES = [
  {
    name: 'Микроманипулятор', skill: 'crafting', skillName: 'Ремесла',
    family: 'skill-crafting-arms', flavor: 'Приводы обеих рук согласуют усилие и стабилизируют инструмент.',
    ids: ['081fdcbd108b101d', '9f76546d3dc42d88', 'b9d941d91796ff41', '6739dd450e12689c'],
  },
  {
    name: 'Усиленные мышцы', skill: 'athletics', skillName: 'Атлетики',
    family: 'skill-athletics-arms', flavor: 'Миомеры распределяют нагрузку между руками при тяге и удержании.',
    ids: ['8cad83df403a6a42', '1dc37b5925187b16', '8c5eb38c7e9f1975', 'b733c100b8445fcb'],
  },
  {
    name: 'Микросервопривод', skill: 'thievery', skillName: 'Воровства',
    family: 'skill-thievery-hands', flavor: 'Сервоприводы гасят встречные колебания при работе пальцами.',
    ids: ['f6e33928e9cc13ab', '0a180b0b564fbd16', 'dbefeed01d71b252', '902295678dcf4008'],
  },
  {
    name: 'Гибкие мышцы', skill: 'acrobatics', skillName: 'Акробатики',
    family: 'skill-acrobatics-legs', flavor: 'Миомеры синхронно переносят вес и корректируют положение тела.',
    ids: ['398687f824831076', '14055eea215b7a0f', '9f1dc446da715bcb', '92332750a40a3372'],
  },
  {
    name: 'Биометрический анализатор', skill: 'medicine', skillName: 'Медицины',
    family: 'skill-medicine-eyes', flavor: 'Два сенсорных канала сверяют показания и отсеивают помехи при диагностике.',
    ids: ['4ed0b6922e6b2a14', 'e276654d47461acd', '4c1faab9cf62705a', 'aabc608e47a6d3b7'],
  },
  {
    name: 'Предиктивная оптика', skill: 'perception', skillName: 'Восприятия',
    family: 'skill-perception-eyes', flavor: 'Оптика совмещает два сенсорных потока и быстрее выделяет движение.',
    ids: ['2bf957dfcdfd9380', '9643df33f6f5a3c3', 'f991defd3655a553', 'a1dbde2eb70095e9'],
  },
];
const SERIES_BY_ID = new Map(SERIES.flatMap(series => series.ids.map(id => [id, series])));
const SLOT_PATH = `flags.${REMASTER}.slotsUsed`;
const FAMILY_PATH = `flags.${REMASTER}.exclusiveFamily`;
const DESCRIPTION_PATH = 'system.description.value';
const PAIR_HEADING = '<strong>Сопряжение:</strong>';

function seriesOf(item) {
  if (item?.type !== 'equipment') return undefined;
  return SERIES_BY_ID.get(legacyLibraryItemId(item._source
    ? { ...item._source, sourceId: item.sourceId }
    : item, 'implants'));
}

function pairSlug(series) {
  return 'cpel-paired-skill-' + series.skill;
}

function pairedRule(rule, series) {
  return rule?.key === 'FlatModifier' && rule.slug === pairSlug(series);
}

export function pairedSkillImplantUpdate(source, id) {
  if (source.type !== 'equipment') return null;
  const description = source.system?.description?.value;
  const flags = source.flags?.[REMASTER];
  const changes = {};

  if (id === REINFORCED_LIMB) {
    if (flags?.slotsUsed === 1) changes[SLOT_PATH] = 0;
    const text = description?.replace(/(<strong>Слоты:<\/strong>\s*)1(?=\s*<\/p>)/u, (_match, label) => label + '0');
    if (text !== description) changes[DESCRIPTION_PATH] = text;
  } else {
    const series = SERIES_BY_ID.get(id);
    if (!series) return null;
    if (flags?.exclusiveFamily === series.family) changes[FAMILY_PATH] = '';

    const rules = source.system?.rules;
    if (Array.isArray(rules) && !rules.some(rule => pairedRule(rule, series))) {
      changes['system.rules'] = [...rules, {
        key: 'FlatModifier', selector: series.skill, type: 'circumstance', value: 1,
        slug: pairSlug(series), label: `Сопряжение — ${series.name}`,
      }];
    }
    if (typeof description === 'string' && !description.includes(PAIR_HEADING)) {
      const paragraph = `<p>${PAIR_HEADING} ${series.flavor} Когда два модуля этой серии закреплены на установленных базах, вы получаете бонус обстоятельства +1 к проверкам @Check[${series.skill}]{${series.skillName}}. Можно сочетать разные версии. Лимит установки — два модуля на серию.</p>`;
      const divider = description.search(/<hr\b/u);
      changes[DESCRIPTION_PATH] = divider < 0
        ? description + paragraph
        : description.slice(0, divider) + paragraph + description.slice(divider);
    }
  }

  return Object.keys(changes).length ? changes : null;
}

export function pairedSkillInstallError(CyberwareTab, actor, item) {
  const series = seriesOf(item);
  if (!series) return null;
  const installed = Array.from(actor.items ?? []).filter(candidate =>
    candidate.id !== item.id && CyberwareTab.isInstalled(candidate) && seriesOf(candidate) === series);
  return installed.length >= PAIR_SIZE
    ? `Уже установлены два модуля серии «${series.name}». Сначала извлеките один из них.`
    : null;
}

export function installPairedSkillImplantLimit(CyberwareTab) {
  const validate = CyberwareTab?.installationValidation;
  if (typeof validate !== 'function' || validate[LIMIT_PATCH]) return;
  function installationValidation(actor, item) {
    return validate.call(this, actor, item) || pairedSkillInstallError(this, actor, item);
  }
  Object.defineProperty(installationValidation, LIMIT_PATCH, { value: true });
  CyberwareTab.installationValidation = installationValidation;
}

export function installPairedSkillStackGuard(Equipment) {
  const prototype = Equipment?.prototype;
  const canStack = prototype?.isStackableWith;
  if (typeof canStack !== 'function' || canStack[STACK_PATCH]) return;
  function isStackableWith(candidate) {
    // Each implant needs its own parent link and consumes installation costs.
    if (seriesOf(this) || seriesOf(candidate)) return false;
    return canStack.call(this, candidate);
  }
  Object.defineProperty(isStackableWith, STACK_PATCH, { value: true });
  prototype.isStackableWith = isStackableWith;
}

function hasMountedPair(item, CyberwareTab, series) {
  const items = item.actor?.items;
  if (!items || !CyberwareTab) return false;
  const mounted = candidate => {
    if (!CyberwareTab.isInstalled(candidate)) return false;
    const parentId = CyberwareTab.getFlag(candidate, 'parentId');
    if (!parentId) return false;
    const base = items.get ? items.get(parentId) : Array.from(items).find(entry => entry.id === parentId);
    return !!base && CyberwareTab.getImplantType(base) === 'base' && CyberwareTab.isInstalled(base);
  };
  return mounted(item) && Array.from(items).some(candidate =>
    candidate.id !== item.id && seriesOf(candidate) === series && mounted(candidate));
}

export function preparePairedSkillImplant(item, CyberwareTab, prepareRules) {
  const series = seriesOf(item);
  const rules = item.system?.rules;
  if (!series || !rules?.some?.(rule => pairedRule(rule, series)) || hasMountedPair(item, CyberwareTab, series)) {
    return prepareRules();
  }
  // Keep the rule indices stable for SF2e and leave the editable card intact.
  item.system.rules = rules.map(rule => pairedRule(rule, series) ? { ...rule, ignored: true } : rule);
  try {
    return prepareRules();
  } finally {
    item.system.rules = rules;
  }
}
