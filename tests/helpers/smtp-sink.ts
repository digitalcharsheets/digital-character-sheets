import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  SMTPServer,
  type SMTPServerDataStream,
  type SMTPServerEnvelope,
  type SMTPServerSession,
} from 'smtp-server';

/**
 * In-process SMTP-приёмник для интеграционных тестов: настоящий SMTP на
 * `127.0.0.1:0` (STARTTLS + AUTH), без Docker и внешней сети. Тестовый
 * CA/сертификат генерируется `openssl`; если его нет, тест условно
 * пропускается с причиной, а не отключается молча.
 */

export interface SinkMessage {
  raw: string;
  envelope: SMTPServerEnvelope;
  secure: boolean;
}

export interface SmtpSink {
  port: number;
  messages: SinkMessage[];
  close: () => Promise<void>;
}

export function hasOpenssl(): boolean {
  return spawnSync('openssl', ['version'], { stdio: 'ignore' }).status === 0;
}

export interface TestCertificates {
  keyPath: string;
  certPath: string;
  caPath: string;
}

/**
 * CA + серверный сертификат с SAN `localhost`/`127.0.0.1`. Приватный ключ
 * тестовый, не секрет, и лежит во временном каталоге.
 */
export function generateTestCertificates(dir: string): TestCertificates {
  const caKey = path.join(dir, 'ca.key');
  const caCert = path.join(dir, 'ca.crt');
  const serverKey = path.join(dir, 'server.key');
  const serverCsr = path.join(dir, 'server.csr');
  const serverCert = path.join(dir, 'server.crt');
  const ext = path.join(dir, 'ext.cnf');

  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-days',
      '2',
      '-nodes',
      '-keyout',
      caKey,
      '-out',
      caCert,
      '-subj',
      '/CN=DCS Test CA',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
    ],
    { stdio: 'ignore' },
  );

  execFileSync(
    'openssl',
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      serverKey,
      '-out',
      serverCsr,
      '-subj',
      '/CN=localhost',
    ],
    { stdio: 'ignore' },
  );

  fs.writeFileSync(
    ext,
    [
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
      'basicConstraints=CA:FALSE',
      'keyUsage=digitalSignature,keyEncipherment',
      'extendedKeyUsage=serverAuth',
      '',
    ].join('\n'),
  );

  execFileSync(
    'openssl',
    [
      'x509',
      '-req',
      '-in',
      serverCsr,
      '-CA',
      caCert,
      '-CAkey',
      caKey,
      '-CAcreateserial',
      '-days',
      '2',
      '-sha256',
      '-extfile',
      ext,
      '-out',
      serverCert,
    ],
    { stdio: 'ignore' },
  );

  return { keyPath: serverKey, certPath: serverCert, caPath: caCert };
}

export interface SmtpSinkOptions {
  user: string;
  password: string;
  certificates: TestCertificates;
}

/** Поднять приёмник и вернуть фактический порт; закрыть — `close()`. */
export async function createSmtpSink(
  options: SmtpSinkOptions,
): Promise<SmtpSink> {
  const messages: SinkMessage[] = [];

  const server = new SMTPServer({
    secure: false,
    hideSTARTTLS: false,
    authOptional: false,
    key: fs.readFileSync(options.certificates.keyPath),
    cert: fs.readFileSync(options.certificates.certPath),
    onAuth(auth, _session, callback) {
      if (
        auth.username === options.user &&
        auth.password === options.password
      ) {
        callback(null, { user: options.user });
        return;
      }
      callback(new Error('invalid credentials'));
    },
    onData(
      stream: SMTPServerDataStream,
      session: SMTPServerSession,
      callback: (err?: Error | null) => void,
    ) {
      let raw = '';
      stream.on('data', (chunk: Buffer | string) => {
        raw += chunk.toString();
      });
      stream.on('end', () => {
        messages.push({
          raw,
          envelope: session.envelope,
          secure: session.secure,
        });
        callback();
      });
    },
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('SMTP sink did not expose a TCP port.');
  }

  return {
    port: address.port,
    messages,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
