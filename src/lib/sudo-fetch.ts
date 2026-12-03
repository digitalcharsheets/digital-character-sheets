/**
 * Повторить защищённый запрос после подтверждения личности.
 *
 * Первый ответ с `403 sudo_required` открывает общий `ReauthDialog`; если
 * пользователь подтвердил личность, запрос повторяется ровно один раз — с
 * той же cookie, которую сервер уже поставил. Остальные 403 (неверный пароль,
 * чужой ресурс) не переспрашивают.
 */
export async function fetchWithSudo(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  requestSudo: () => Promise<boolean>,
): Promise<Response> {
  const first = await fetch(input, init);
  if (first.status !== 403) return first;

  const data = (await first
    .clone()
    .json()
    .catch(() => null)) as { reason?: string } | null;
  if (data?.reason !== 'sudo_required') return first;

  const confirmed = await requestSudo();
  if (!confirmed) return first;
  return fetch(input, init);
}
