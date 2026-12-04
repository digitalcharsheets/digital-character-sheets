import { deleteOwnAccount } from '@/lib/api/profile-delete';

/**
 * Удаление аккаунта через `POST`: тело `DELETE` теряется на части прокси,
 * поэтому старый `DELETE /api/auth/profile` удалён. Логика —
 * `src/lib/api/profile-delete.ts`.
 */
export async function POST(request: Request) {
  return deleteOwnAccount(request);
}
