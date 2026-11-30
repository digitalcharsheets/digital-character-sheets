import { resolveRequestLanguage, type Language } from '../language';
import type { StoredUser } from '../user-schema';

/**
 * Локаль письма: выбранный пользователем язык важнее браузера; иначе cookie
 * `dcs_language`, затем `Accept-Language`, иначе `ru`. Локаль фиксируется при
 * постановке в очередь — письмо не должно менять язык между попытками.
 */
export function mailLocale(request: Request, user: StoredUser): Language {
  if (user.language) return user.language;
  return resolveRequestLanguage(
    request.headers.get('cookie'),
    request.headers.get('accept-language'),
  );
}

/** Локаль по заголовкам запроса, без профиля (форма «забыли пароль»). */
export function mailRequestLocale(request: Request): Language {
  return resolveRequestLanguage(
    request.headers.get('cookie'),
    request.headers.get('accept-language'),
  );
}
