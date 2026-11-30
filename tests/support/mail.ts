import type { MailTransport, OutgoingMail } from '@/lib/mail/transport';

/**
 * Fake-транспорт для юнитов: не открывает сеть, складывает письма в массив и
 * умеет один раз упасть заданной ошибкой (bounce/retry проверяются без SMTP).
 */
export interface FakeMailTransport extends MailTransport {
  sent: OutgoingMail[];
  nextError: (Error & { responseCode?: number }) | null;
}

export function createFakeMailTransport(): FakeMailTransport {
  const transport: FakeMailTransport = {
    sent: [],
    nextError: null,
    async send(mail: OutgoingMail) {
      if (transport.nextError) {
        const error = transport.nextError;
        transport.nextError = null;
        throw error;
      }
      transport.sent.push(mail);
      return { messageId: `fake:${transport.sent.length}` };
    },
  };
  return transport;
}
