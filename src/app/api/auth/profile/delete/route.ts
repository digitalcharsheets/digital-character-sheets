import { deleteOwnAccount } from '@/lib/identity';

/**
 * Удаление аккаунта через `POST`: тело `DELETE` теряется на части прокси,
 * поэтому старый `DELETE /api/auth/profile` удалён. Логика —
 * `src/lib/identity/account/delete-route.ts`.
 */
export async function POST(request: Request) {
  return deleteOwnAccount(request);
}
