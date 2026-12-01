import { sameLegacyRule } from './legacy-migration-source.mjs';

function unpairedModifier(rule, mode) {
  const { label, predicate, ...base } = rule;
  const conditions = predicate.filter(condition => condition !== `${mode}:single`);
  return conditions.length ? { ...base, predicate: conditions } : base;
}

export function upgradeLegacyPairModifiers(rules, stockRules, mode) {
  if (!Array.isArray(rules) || rules.some(rule =>
    rule?.predicate?.some?.(condition => condition === `${mode}:single` || condition === `${mode}:paired`))) return null;
  let changed = false;
  const next = rules.flatMap(rule => {
    const single = stockRules.find(stock => {
      if (stock.key !== 'FlatModifier' || !stock.predicate?.includes(`${mode}:single`)) return false;
      const base = unpairedModifier(stock, mode);
      const label = stock.label?.replace(/ — 1(?: модуль)?$/u, '');
      const compatibleType = base.type === 'status' || base.type === 'circumstance';
      return [base.type, ...(compatibleType ? ['item'] : [])].some(type =>
        sameLegacyRule(rule, { ...base, type }) || (label && sameLegacyRule(rule, { ...base, type, label })));
    });
    if (!single) return [rule];
    changed = true;
    const paired = stockRules.find(stock => stock.key === 'FlatModifier' &&
      stock.predicate?.includes(`${mode}:paired`) && sameLegacyRule(stock.selector, single.selector));
    return structuredClone(paired ? [single, paired] : [single]);
  });
  return changed ? next : null;
}

export function restoreRocklinRules(rules, oldRules, stockRules) {
  if (!Array.isArray(rules)) return null;
  const oldMode = oldRules[0];
  const mode = rules.find(rule => rule?.key === 'RollOption' && rule.option === oldMode.option);
  if (!mode || !sameLegacyRule({ ...mode, selection: oldMode.selection }, oldMode)) return null;
  const oldBonuses = oldRules.slice(1);
  const found = oldBonuses.map(old => rules.findIndex(rule => sameLegacyRule(rule, old)));
  if (found.some(index => index < 0) || rules.some((rule, index) => !found.includes(index) &&
    rule?.key === 'FlatModifier' && oldBonuses.some(old => sameLegacyRule(rule.selector, old.selector)) &&
    rule.predicate?.some?.(condition => condition === `${oldMode.option}:single` || condition === `${oldMode.option}:paired`))) return null;

  return rules.flatMap((rule, index) => {
    if (rule === mode) return [{ ...structuredClone(stockRules[0]), selection: mode.selection }];
    const oldIndex = found.indexOf(index);
    if (oldIndex < 0) return [rule];
    return structuredClone(stockRules.filter(stock => stock.key === 'FlatModifier' &&
      sameLegacyRule(stock.selector, oldBonuses[oldIndex].selector)));
  });
}
