import { DisplayUnavailable } from '@/components/parties/display-unavailable';

/**
 * Недоступная ссылка экрана: тот же вид, что и при отзыве во время просмотра.
 * Next отдаёт HTTP 404, поэтому `TV 404 after revoke` верно и для страницы, и
 * для опроса API.
 */
export default function DisplayNotFound() {
  return <DisplayUnavailable />;
}
