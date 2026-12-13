/**
 * ─── LANDMARK: ADMIN USER MANAGEMENT ────────────────────────────────────────
 * Слой операций админки над `users/<uid>`:
 *   • список пользователей (активные + корзина) с фильтрами и страницами;
 *   • список листов конкретного пользователя (активные, архив, корзина);
 *   • правка полей (логин, отображаемое имя, пароль, роль, блокировка);
 *   • создание, удаление и восстановление аккаунта.
 *
 * Всё, что меняет профиль/индекс, выполняется под `withDataLock` и
 * переиспользует ту же схему, что обычная авторизация. Инварианты:
 *   • нельзя удалить/заблокировать себя;
 *   • нельзя оставить систему без активного администратора (последний админ
 *     не удаляется, не блокируется и не разжаловывается);
 *   • логин остаётся уникальным ключом индекса, а логин/подтверждённый email
 *     удалённого аккаунта зарезервированы, пока каталог в корзине.
 */
export { listCharactersForAdmin } from './account/characters';
export { deleteUserByAdmin } from './account/delete';
export { restoreUserByAdmin } from './account/restore';
export { createUserByAdmin } from './users/create';
export type { AdminCreateUserInput } from './users/create';
export { listUsersForAdmin } from './users/list';
export { updateUserByAdmin } from './users/patch';
export type {
  AdminUsersList,
  AdminUsersQuery,
  AdminUsersSort,
} from './users/types';
