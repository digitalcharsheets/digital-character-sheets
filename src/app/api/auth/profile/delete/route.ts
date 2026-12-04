import { deleteOwnAccount } from '@/lib/api/profile-delete';

/**
 * Удаление аккаунта через `POST`: тело `DELETE /api/auth/profile` теряется на
 * части прокси, и запрос без пароля отвечал `400` вместо удаления. Логика
 * общая с deprecated-путём, см. `src/lib/api/profile-delete.ts`.
 */
export async function POST(request: Request) {
  return deleteOwnAccount(request);
}
