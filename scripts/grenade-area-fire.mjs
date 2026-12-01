import { usesGrenadeClassFortitude } from './catalog-item-corrections-1646.mjs';
import { isLibraryItemSource } from './library-item-scope.mjs';

const MOD = 'cyberpunk-equipment-library';
const WEAPON_PACK = `Compendium.${MOD}.weapons.`;

function isFortitudeGrenade(item, originSourceId) {
  const source = item?._source ?? item;
  const references = [originSourceId, item?.uuid, item?.sourceId, source?._stats?.compendiumSource,
    source?._stats?.duplicateSource, source?.flags?.core?.sourceId]
    .filter(reference => typeof reference === 'string' && reference.startsWith('Compendium.'));
  if (references.some(reference => !reference.startsWith(WEAPON_PACK))) return false;
  if (references.length) return references.some(reference => usesGrenadeClassFortitude(reference.split('.').at(-1)));
  return isLibraryItemSource(item) && usesGrenadeClassFortitude(source?._id);
}

function areaContext(message) {
  const context = message.flags?.sf2e?.context;
  return context?.type === 'area-fire' ? context : null;
}

function handGrenade(message) {
  const item = message.item;
  return (!item || item.type === 'weapon') && isFortitudeGrenade(item, message.flags?.sf2e?.origin?.sourceId);
}

function loadedGrenade(item) {
  if (item?.type !== 'weapon') return false;
  // SF2e selects the first compatible loaded round for reload weapons and the
  // selected inventory item for reload 0 weapons.
  const ammo = (item.realItem ?? item).ammo;
  const uses = ammo?.system?.uses;
  return ammo?.type === 'ammo' && Number(ammo.quantity ?? ammo.system?.quantity ?? 1) > 0 &&
    !(Number(uses?.max) > 1 && Number(uses?.value) <= 0) && isFortitudeGrenade(ammo);
}

function recordFortitudeSave(message) {
  const context = areaContext(message);
  if (!context || !(handGrenade(message) || loadedGrenade(message.item))) return;
  const actor = message.actor ?? message.item?.actor;
  const classDC = actor?.getStatistic?.('class')?.dc;
  const value = classDC?.value > 0 ? classDC.value : context.dc?.value;
  if (!Number.isFinite(value) || value <= 0) return;
  const dc = { value, label: classDC?.label ?? context.dc?.label };
  message.updateSource({
    [`flags.${MOD}.grenadeFortitude`]: { dc, breakdown: classDC?.breakdown ?? null },
    'flags.sf2e.context.dc': dc,
  });
}

async function rollFortitude(message, dc, event) {
  const user = game.user;
  const tokens = user.getActiveTokens();
  if (!tokens.length) {
    ui.notifications.error('PF2E.ErrorMessage.NoTokenSelected', { localize: true });
    return;
  }
  const skipByDefault = !user.settings?.showCheckDialogs;
  const options = {
    skipDialog: event.shiftKey ? !skipByDefault : skipByDefault,
    ...(event.ctrlKey || event.metaKey ? { messageMode: user.isGM ? 'gm' : 'blind' } : {}),
    dc,
    item: message.item,
    origin: message.item?.actor ?? message.actor,
  };
  await Promise.all(tokens.map(token => token.actor?.saves?.fortitude?.check?.roll(options)));
}

function renderFortitudeSave(message, html) {
  const context = areaContext(message);
  if (!context) return;
  // A historical hand-grenade card identifies its item, unlike a launcher
  // card created before the loaded round was recorded.
  const snapshot = message.flags?.[MOD]?.grenadeFortitude ?? (handGrenade(message) ? { dc: context.dc } : null);
  if (!Number.isFinite(snapshot?.dc?.value)) return;
  const nativeButton = html.querySelector?.('[data-action="roll-area-save"]');
  if (!nativeButton) return;
  const button = nativeButton.cloneNode(true);
  // SF2e can also register its direct chat listener before this render hook.
  // A fresh node without the native action dispatches only the custom save.
  delete button.dataset.action;
  if (snapshot.breakdown) button.dataset.ownerTitle = snapshot.breakdown;
  else if (message.flags?.[MOD]?.grenadeFortitude) delete button.dataset.ownerTitle;
  const type = game.i18n.localize(CONFIG.PF2E.saves.fortitude);
  button.innerHTML = game.i18n.format('PF2E.SaveDCLabelBasic', { dc: snapshot.dc.value, type });
  button.addEventListener('click', async event => {
    try {
      await rollFortitude(message, snapshot.dc, event);
    } catch (error) {
      console.error(`[${MOD}] Спасбросок гранаты`, error);
      ui.notifications.error(error.message);
    }
  });
  nativeButton.replaceWith(button);
}

if (globalThis.Hooks?.on) {
  Hooks.on('preCreateChatMessage', recordFortitudeSave);
  Hooks.on('renderChatMessageHTML', renderFortitudeSave);
}
