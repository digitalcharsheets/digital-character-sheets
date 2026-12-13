import { ref } from './helpers';

/** Домен auth: schemas; собран из монолита без изменения контракта. */
export const authSchemas = {
  AuthUser: {
    type: 'object',
    required: [
      'uid',
      'username',
      'displayName',
      'hasRecoveryPhrase',
      'role',
      'isBlocked',
      'mustChangePassword',
    ],
    properties: {
      uid: { type: 'string', format: 'uuid' },
      username: { type: 'string', description: 'Normalized login.' },
      displayName: { type: 'string' },
      hasRecoveryPhrase: { type: 'boolean' },
      role: { type: 'string', enum: ['user', 'tester', 'admin'] },
      isBlocked: { type: 'boolean' },
      mustChangePassword: {
        type: 'boolean',
        description:
          'True for the generated bootstrap administrator until the password is changed.',
      },
      language: {
        type: 'string',
        enum: ['en', 'ru'],
        description:
          'Chosen UI language. Absent when the account never picked one; the first document then follows the `dcs_language` cookie or `Accept-Language`.',
      },
      contactEmail: {
        type: 'string',
        description:
          'Optional normalized mail contact copied from an email login. Never used for authentication.',
      },
      contactEmailVerifiedAt: { type: 'string', format: 'date-time' },
      contactEmailStatus: {
        type: 'string',
        enum: ['ok', 'bounced'],
      },
      pendingContactEmail: {
        type: 'string',
        description:
          'Candidate address while an email login change is being confirmed; only exposed when mail is enabled.',
      },
      mailEnabled: {
        type: 'boolean',
        description: 'Whether the instance config enables the mail channel.',
      },
      mailAvailable: {
        type: 'boolean',
        description:
          'Whether the enabled mail channel has a complete configuration.',
      },
    },
    additionalProperties: true,
  },
  LoginRequest: {
    type: 'object',
    required: ['username', 'password'],
    properties: {
      username: {
        type: 'string',
        description: 'Login (case-insensitive).',
      },
      password: {
        type: 'string',
        description:
          'Not length-checked on login: accounts created before the 12-character policy must still be able to sign in.',
      },
      displayName: {
        type: 'string',
        description: 'Optional, only used if the account is created.',
      },
      totpCode: {
        type: 'string',
        description:
          'TOTP code or one-time backup code, sent inline for the one-step flow. Without it an account with a second factor gets `200 twoFactorRequired` plus the `dcs_2fa` challenge cookie instead of a session; a wrong code answers `401 totp_invalid`.',
      },
      consent: {
        type: 'boolean',
        description:
          'Acceptance of the current privacy policy. Needed only when the account has not accepted it yet: without it the login answers `403 privacy_consent_required` and no session cookie is set.',
      },
      privacyVersion: {
        type: 'string',
        description:
          'Version being accepted, compared with the server constant. A stale version answers `400 privacy_version_mismatch`.',
      },
      termsVersion: {
        type: 'string',
        description:
          'Version of the terms of use being accepted, when the instance has them enabled. A stale or missing version answers `400 terms_version_mismatch`.',
      },
    },
    additionalProperties: false,
  },
  TwoFactorCodeRequest: {
    type: 'object',
    properties: {
      method: {
        type: 'string',
        enum: ['email'],
        description: 'Only email delivers a code; TOTP needs no request.',
      },
    },
    additionalProperties: false,
  },
  TwoFactorCodeSentResponse: {
    type: 'object',
    required: ['success', 'method', 'sentTo', 'expiresAt'],
    properties: {
      success: { type: 'boolean' },
      method: { type: 'string', enum: ['email'] },
      sentTo: {
        type: 'string',
        description: 'Masked address, e.g. `a***@example.com`.',
      },
      expiresAt: { type: 'string', format: 'date-time' },
      codeLength: { type: 'integer', enum: [6] },
      retryAfterSeconds: {
        type: 'integer',
        description: 'How long the resend button stays disabled.',
      },
    },
    additionalProperties: false,
  },
  TwoFactorVerifyRequest: {
    type: 'object',
    required: ['method', 'code'],
    properties: {
      method: { type: 'string', enum: ['totp', 'email'] },
      code: {
        type: 'string',
        description:
          'Six digits for email, six digits or a backup code for TOTP.',
      },
    },
    additionalProperties: false,
  },
  EmailOtpToggleRequest: {
    type: 'object',
    required: ['currentPassword'],
    properties: {
      currentPassword: { type: 'string' },
      code: {
        type: 'string',
        description:
          'Current TOTP or backup code; required only when TOTP is enabled.',
      },
    },
    additionalProperties: false,
  },
  TotpSetupRequest: {
    type: 'object',
    required: ['currentPassword'],
    properties: { currentPassword: { type: 'string' } },
    additionalProperties: false,
  },
  TotpSetupResponse: {
    type: 'object',
    required: ['success', 'secret', 'otpauthUri', 'qrDataUrl'],
    properties: {
      success: { type: 'boolean' },
      secret: {
        type: 'string',
        description: 'Base32 secret, shown exactly once.',
      },
      otpauthUri: { type: 'string' },
      qrDataUrl: {
        type: 'string',
        description:
          'SVG QR code for `otpauthUri` as a data URL; generated locally, never sent to a third party.',
      },
    },
    additionalProperties: false,
  },
  TotpCodeRequest: {
    type: 'object',
    required: ['code'],
    properties: {
      code: { type: 'string', description: '6-digit TOTP code.' },
    },
    additionalProperties: false,
  },
  TotpDisableRequest: {
    type: 'object',
    required: ['currentPassword', 'code'],
    properties: {
      currentPassword: { type: 'string' },
      code: {
        type: 'string',
        description: 'Current TOTP code or a backup code.',
      },
    },
    additionalProperties: false,
  },
  TotpBackupCodesRequest: {
    type: 'object',
    required: ['currentPassword'],
    properties: { currentPassword: { type: 'string' } },
    additionalProperties: false,
  },
  TotpBackupCodesResponse: {
    type: 'object',
    required: ['success', 'backupCodes'],
    properties: {
      success: { type: 'boolean' },
      backupCodes: {
        type: 'array',
        items: { type: 'string' },
        description: 'Ten one-time codes, shown exactly once.',
      },
    },
    additionalProperties: false,
  },
  RegisterRequest: {
    type: 'object',
    required: ['username', 'password', 'displayName', 'recoveryPhrase'],
    properties: {
      username: { type: 'string' },
      password: {
        type: 'string',
        minLength: 12,
        maxLength: 128,
        description:
          'Password policy: at least 12 characters. Stored as a salted scrypt hash.',
      },
      displayName: { type: 'string' },
      recoveryPhrase: ref('RecoveryPhrase'),
    },
    additionalProperties: false,
  },
  AuthSessionResponse: {
    type: 'object',
    required: ['success', 'user'],
    properties: {
      success: { type: 'boolean' },
      isNewUser: { type: 'boolean' },
      user: ref('AuthUser'),
    },
    additionalProperties: false,
  },
  AuthUserResponse: {
    type: 'object',
    required: ['success', 'user'],
    properties: {
      success: { type: 'boolean' },
      user: ref('AuthUser'),
    },
    additionalProperties: false,
  },
  EmailVerifyQueued: {
    type: 'object',
    required: ['success', 'expiresAt'],
    properties: {
      success: { type: 'boolean' },
      expiresAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: true,
  },
  EmailVerifyConfirmRequest: {
    type: 'object',
    required: ['token'],
    properties: {
      token: {
        type: 'string',
        description: 'Single-use token from the fragment of the email link.',
      },
    },
  },
  EmailRemoveRequest: {
    type: 'object',
    required: ['currentPassword'],
    properties: {
      currentPassword: { type: 'string' },
      code: {
        type: 'string',
        description:
          'Current TOTP or backup code, required when two-factor authentication is enabled.',
      },
    },
  },
  EmailStatusResponse: {
    type: 'object',
    required: ['success', 'enabled', 'available'],
    properties: {
      success: { type: 'boolean' },
      enabled: { type: 'boolean' },
      available: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  EmailAddRequest: {
    type: 'object',
    required: ['email', 'currentPassword'],
    properties: {
      email: { type: 'string', format: 'email' },
      currentPassword: { type: 'string' },
      code: {
        type: 'string',
        description:
          'Current TOTP or backup code, required when two-factor authentication is enabled.',
      },
    },
  },
  EmailResetRequest: {
    type: 'object',
    required: ['identifier'],
    properties: {
      identifier: {
        type: 'string',
        description: 'Login or confirmed email address.',
      },
    },
  },
  EmailResetConfirmRequest: {
    type: 'object',
    required: ['token', 'newPassword'],
    properties: {
      token: { type: 'string' },
      newPassword: { type: 'string', minLength: 12, maxLength: 128 },
    },
  },
  RecoveryPhrase: {
    type: 'string',
    maxLength: 256,
    anyOf: [{ minLength: 24 }, { pattern: '^\\s*\\S+(\\s+\\S+){5,}\\s*$' }],
    description:
      'At least 6 words or 24 characters (normalized: case and extra spaces ignored), at most 256 characters.',
  },
  RecoveryToken: {
    type: 'string',
    description:
      'Single-use token from POST /api/auth/recover/verify. Valid for 15 minutes, burned on a successful exchange, and never returned as a session cookie.',
  },
  RecoveryRequest: {
    type: 'object',
    required: ['token', 'newPassword'],
    properties: {
      token: ref('RecoveryToken'),
      newPassword: { type: 'string', minLength: 12, maxLength: 128 },
      newRecoveryPhrase: {
        ...ref('RecoveryPhrase'),
        description:
          'Optional; when omitted the current phrase is kept. When present, must satisfy the phrase policy.',
      },
    },
    additionalProperties: false,
  },
  RecoveryVerifyRequest: {
    type: 'object',
    required: ['username', 'recoveryPhrase'],
    properties: {
      username: { type: 'string' },
      recoveryPhrase: {
        type: 'string',
        description:
          'The whole phrase. Case and extra spaces are ignored; the set and order of words are not.',
      },
    },
    additionalProperties: false,
  },
  RecoveryVerifyResponse: {
    type: 'object',
    required: ['success', 'token', 'expiresAt'],
    properties: {
      success: { type: 'boolean' },
      token: ref('RecoveryToken'),
      expiresAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  RecoveryUpdateRequest: {
    type: 'object',
    required: ['token', 'newPassword'],
    properties: {
      token: ref('RecoveryToken'),
      newPassword: { type: 'string', minLength: 12, maxLength: 128 },
      newRecoveryPhrase: ref('RecoveryPhrase'),
    },
    additionalProperties: false,
  },
};
