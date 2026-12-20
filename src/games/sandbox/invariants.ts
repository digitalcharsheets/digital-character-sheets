import type { CharacterInvariantIssue } from '../types';
import type { SandboxCharacter } from './types';

/**
 * ─── LANDMARK: SANDBOX INVARIANTS ──────────────────────────────────────────
 * Живой эталон контракта плагина обязан показать и необязательный хук
 * `validate`: правила, которые UI соблюдает, а схема выразить не может.
 *
 *   • строка коллекции без имени/подписи не опознаётся в списке и журнале —
 *     UI такие строки не сохраняет (`items` фильтрует пустые, покупка с
 *     пустой подписью запрещена `purchaseIssues`);
 *   • id строк уникальны внутри коллекции: по id идут удаление, правка и
 *     перестановка, дубль ломает адресацию. UI выдаёт id генератором.
 *
 * Старый лист с дублем id не запирается навсегда: `validateCharacterPatch`
 * отклоняет только новое нарушение, а правка другого поля проходит. Сумма
 * покупок и `xp.spent` намеренно не сверяются: старые листы правили опыт
 * руками, а клампы `buyPurchase`/`removePurchase` допускают расхождение.
 */
export function validateSandbox(
  character: SandboxCharacter,
): readonly CharacterInvariantIssue[] {
  const issues: CharacterInvariantIssue[] = [];

  const checkUniqueIds = (
    entries: readonly { id: string }[],
    field: 'items' | 'purchases' | 'conditions',
  ): void => {
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (seen.has(entry.id)) {
        issues.push({
          path: `${field}.${index}.id`,
          message: `Duplicate ${field} id "${entry.id}"`,
        });
        return;
      }
      seen.add(entry.id);
    });
  };

  (character.items ?? []).forEach((item, index) => {
    if (item.name.trim() === '') {
      issues.push({
        path: `items.${index}.name`,
        message: 'Item name must not be empty',
      });
    }
  });
  (character.purchases ?? []).forEach((purchase, index) => {
    if (purchase.label.trim() === '') {
      issues.push({
        path: `purchases.${index}.label`,
        message: 'Purchase label must not be empty',
      });
    }
  });

  checkUniqueIds(character.items ?? [], 'items');
  checkUniqueIds(character.purchases ?? [], 'purchases');
  checkUniqueIds(character.conditions ?? [], 'conditions');

  return issues;
}
