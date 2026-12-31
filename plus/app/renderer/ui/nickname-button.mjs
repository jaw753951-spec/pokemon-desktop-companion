import { el } from '../core/dom.mjs';
import { t } from '../core/i18n.mjs';
import { prompt } from './dialog.mjs';
import { normalizedNickname } from '../engine/pokemon.mjs';

/**
 * The pencil beside a Pokémon's name that renames it, saved at once.
 *
 * @param {import('../core/app.mjs').App} app
 * @param {import('../engine/session.mjs').Session} session
 * @param {import('../engine/pokemon.mjs').Pokemon} pokemon
 * @param {() => void} refresh
 */
export function nicknameButton(app, session, pokemon, refresh) {
  const label = t('nickname.rename');
  const button = /** @type {HTMLButtonElement} */ (el('button.nickname-edit', {
    type: 'button', title: label, 'aria-label': label, text: '✎',
    onClick: async () => {
      if (button.disabled) return;
      button.disabled = true;
      app.audio.blip('select');
      try {
        const input = await prompt(app, label, {
          initial: pokemon.nickname ?? '',
          placeholder: t('capture.nicknamePlaceholder'),
          maxLength: 40,
          allowEmpty: true,
        });
        if (input === null) return;
        const previous = pokemon.nickname;
        pokemon.nickname = normalizedNickname(input) || null;
        if (pokemon.nickname === previous) return;
        try {
          await session.save();
        } catch {
          pokemon.nickname = previous;
          app.toast(t('nickname.saveFailed'));
          return;
        }
        refresh();
      } finally {
        button.disabled = false;
      }
    },
  }));
  return button;
}
