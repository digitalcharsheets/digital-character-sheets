import { openPartyEventStream } from '@/lib/parties';

/** SSE-инвалидации одного стола; права и лимиты проверяет parties/live. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return openPartyEventStream(request, params);
}
