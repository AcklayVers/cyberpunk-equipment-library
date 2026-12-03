import { STOCK_SUBSTANCE_PARITY } from "./data/substance-parity-1649.mjs";
import { sameLegacyRule } from "./legacy-migration-source.mjs";

function replaceStockRules(rules, before, after) {
  if (!Array.isArray(rules) || sameLegacyRule(rules, after)) return null;
  const matched = new Set();
  for (const expected of before) {
    const index = rules.findIndex((rule, i) => !matched.has(i) && sameLegacyRule(rule, expected));
    if (index === -1) return null;
    matched.add(index);
  }
  if (!before.length && rules.length) return null;
  const custom = rules.filter((_rule, index) => !matched.has(index));
  const merged = [
    ...after.filter(rule => !custom.some(own => sameLegacyRule(own, rule))),
    ...custom,
  ];
  return sameLegacyRule(rules, merged) ? null : merged;
}

export function substanceParityUpdate1649(source, id, { existingActorEffect = false } = {}) {
  const patch = Object.hasOwn(STOCK_SUBSTANCE_PARITY, id) ? STOCK_SUBSTANCE_PARITY[id] : null;
  if (!patch || patch.type !== source.type) return null;
  const update = {};
  for (const [path, { before, after, fragment }] of Object.entries(patch.fields)) {
    const current = path.split(".").reduce((record, key) => record?.[key], source);
    if (path === "system.rules") {
      // Native SF2e resolves choices and formula badges when an effect is created.
      // An already embedded effect has no choice or rolled badge to reuse.
      if (existingActorEffect && (after.some(rule => rule.key === "ChoiceSet") || patch.fields["system.badge"])) continue;
      const rules = replaceStockRules(current, before, after);
      if (rules) update[path] = rules;
    } else if (fragment) {
      if (typeof current === "string" && !current.includes(after) && current.split(before).length === 2) {
        update[path] = current.replace(before, () => after);
      }
    } else if (!(existingActorEffect && path === "system.badge") && sameLegacyRule(current, before)) {
      update[path] = structuredClone(after);
    }
  }
  return Object.keys(update).length ? update : null;
}
