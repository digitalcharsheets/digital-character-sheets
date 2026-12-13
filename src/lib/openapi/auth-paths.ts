import {
  errorResponse,
  jsonBody,
  jsonContent,
  jsonResponse,
  ref,
} from './helpers';

/** Домен auth: paths; собран из монолита без изменения контракта. */
export const authPaths = {
  '/api/auth': {
    post: {
      tags: ['Authentication'],
      operationId: 'login',
      summary: 'Log in',
      description:
        'Checks the password and sets the session cookie (`__Host-dcs_session` in production). Does not create accounts: unknown login returns 404.',
      security: [],
      requestBody: jsonBody(ref('LoginRequest')),
      responses: {
        200: {
          ...jsonResponse('Session cookie set.', ref('AuthSessionResponse')),
          headers: {
            'Set-Cookie': {
              description:
                '`__Host-dcs_session=<uid>.<exp>.<jti>.<hmac>` in production (legacy `dcs_session` accepted during the transition).',
              schema: { type: 'string' },
            },
          },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Account is blocked by an administrator, or the current privacy policy has not been accepted (`reason: privacy_consent_required`); no cookie is set in both cases.',
        ),
        404: errorResponse('No account with this login.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/pre-consent': {
    post: {
      tags: ['Authentication'],
      operationId: 'preConsentDataRights',
      summary: 'Export or delete before accepting the policy',
      description:
        'Data-subject rights do not depend on accepting a new policy version. Checks the password (and TOTP when enabled) without issuing a session: `action: "export"` returns a backup file, `action: "delete"` deletes the account. Available only while the account has not accepted the current version — otherwise `409 consent_not_required`.',
      security: [],
      requestBody: jsonBody(ref('PreConsentRequest')),
      responses: {
        200: {
          description:
            'Backup file (`application/json` with `Content-Disposition`) or `{ success, deleted }` for the delete action.',
          content: {
            'application/json': {
              schema: { type: 'object', additionalProperties: true },
            },
          },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('The account is blocked.'),
        409: errorResponse(
          'The current policy version is already accepted: use the regular sign-in and export.',
        ),
        429: errorResponse('Too many attempts.'),
      },
    },
  },
  '/api/auth/register': {
    post: {
      tags: ['Authentication'],
      operationId: 'register',
      summary: 'Create an account',
      description:
        'Creates a new account with a recovery phrase and immediately signs it in. The password policy (12–128 characters) is enforced here; registrations are limited to 10 per 10 minutes per IP + login.',
      security: [],
      requestBody: jsonBody(ref('RegisterRequest')),
      responses: {
        200: {
          ...jsonResponse(
            'Account created, cookie set.',
            ref('AuthSessionResponse'),
          ),
          headers: {
            'Set-Cookie': { schema: { type: 'string' } },
          },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        409: errorResponse('This login is already registered.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/exists': {
    post: {
      tags: ['Authentication'],
      operationId: 'accountExists',
      summary: 'Check whether a login is taken',
      description:
        'An enumeration oracle, so it is rate limited: 20 checks per 10 minutes per IP + login, then `429` with `Retry-After`.',
      security: [],
      requestBody: jsonBody(ref('ExistsRequest')),
      responses: {
        200: jsonResponse('Check result.', ref('ExistsResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/re-auth': {
    get: {
      tags: ['Authentication'],
      operationId: 'getReauthState',
      summary: 'Sudo window state',
      description:
        'Returns whether the current session has an active 10-minute sudo window and when it ends. The sudo cookie is httpOnly and is not readable by page scripts; this endpoint is the only state source for the settings access panel. `Cache-Control: no-store`.',
      responses: {
        200: jsonResponse('Sudo state.', {
          type: 'object',
          required: ['success', 'active', 'expiresAt'],
          properties: {
            success: { type: 'boolean' },
            active: { type: 'boolean' },
            expiresAt: {
              type: ['string', 'null'],
              format: 'date-time',
              description: 'End of the window, or null when inactive.',
            },
          },
        }),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    post: {
      tags: ['Authentication'],
      operationId: 'createReauth',
      summary: 'Confirm identity for 10 minutes',
      description:
        'Checks the current password and, when TOTP is enabled, a current code or backup code, then sets the httpOnly sudo cookie (`__Host-dcs_sudo` in production) and writes `sudoUntil` to the session record. The window is fixed at 10 minutes and is not extended by actions; no automatic sudo after login. Rate limited 10/10 min per account and IP.',
      requestBody: jsonBody({
        type: 'object',
        required: ['currentPassword'],
        properties: {
          currentPassword: { type: 'string' },
          code: {
            type: 'string',
            description: 'TOTP or backup code; required when TOTP is enabled.',
          },
        },
      }),
      responses: {
        200: {
          ...jsonResponse('Sudo window opened.', {
            type: 'object',
            required: ['success', 'active', 'expiresAt'],
            properties: {
              success: { type: 'boolean' },
              active: { type: 'boolean' },
              expiresAt: { type: 'string', format: 'date-time' },
            },
          }),
          headers: {
            'Set-Cookie': {
              description:
                '`__Host-dcs_sudo=<uid>.<exp>.<jti>.<hmac>` in production (dev `dcs_sudo`); HttpOnly, SameSite=Lax, Max-Age=600.',
              schema: { type: 'string' },
            },
          },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Wrong password or TOTP code (`reason: invalid_password`, `totp_invalid`), or confirmation is required (`reason: sudo_required`).',
        ),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse(
          'TOTP is configured but unavailable (`reason: totp_unavailable`); the password alone does not open the window.',
        ),
      },
    },
    delete: {
      tags: ['Authentication'],
      operationId: 'deleteReauth',
      summary: 'Lock the sudo window',
      description:
        'Clears `sudoUntil` for the current session and erases both sudo cookie names. The session itself stays alive.',
      responses: {
        200: jsonResponse('Sudo window closed.', ref('SimpleSuccess')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/auth/session': {
    get: {
      tags: ['Authentication'],
      operationId: 'currentSession',
      summary: 'Current profile snapshot',
      description:
        'Returns the actual role/username/block state for the session cookie.',
      responses: {
        200: jsonResponse('Current user.', ref('AuthUserResponse')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/auth/logout': {
    post: {
      tags: ['Authentication'],
      operationId: 'logout',
      summary: 'Log out',
      description:
        'Deletes the server-side session record for the current `jti` and clears the cookie, so a copied cookie stops working immediately. Body `{ "all": true }` ends every session of the account («sign out everywhere»).',
      security: [],
      requestBody: {
        required: false,
        content: jsonContent(ref('LogoutRequest')),
      },
      responses: {
        200: jsonResponse(
          'Cookie cleared, session revoked.',
          ref('SimpleSuccess'),
        ),
      },
    },
  },
  '/api/auth/profile': {
    put: {
      tags: ['Authentication'],
      operationId: 'updateProfile',
      summary: 'Update own profile',
      description:
        'Changes login, display name, password and/or recovery phrase. A blank `newPassword` keeps the current password; a new password must satisfy the 12–128 character policy. `currentPassword` is required when the password or the recovery phrase changes, and also when the old or the new login is an email address — together with `totpCode` when two-factor authentication is enabled. A new email address goes to `pendingContactEmail` and is usable only after confirmation. Limited to 10 changes per 10 minutes.',
      requestBody: jsonBody(ref('ProfileUpdateRequest')),
      responses: {
        200: jsonResponse('Updated profile.', ref('AuthUserResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Current password is incorrect.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/profile/delete': {
    post: {
      tags: ['Authentication'],
      operationId: 'deleteProfilePost',
      summary: 'Delete own account',
      description:
        'Irreversibly removes the profile, all character sheets and the login index entry. Requires the current password and, when two-factor authentication is enabled, a code. The session and sudo cookies are cleared in the same response.',
      requestBody: jsonBody(ref('DeleteAccountRequest')),
      responses: {
        200: jsonResponse('Account deleted.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Incorrect password.'),
        404: { $ref: '#/components/responses/NotFound' },
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/phrase': {
    post: {
      tags: ['Authentication'],
      operationId: 'setRecoveryPhrase',
      summary: 'Set own recovery phrase',
      description:
        'Sets the recovery phrase for the session owner. Requires the current account password: a stolen session cookie alone must not grant permanent account takeover through the recovery flow. Other sessions of the account are revoked; the current one stays.',
      requestBody: jsonBody(ref('PhraseRequest')),
      responses: {
        200: jsonResponse('Phrase saved.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Current password is incorrect.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/preferences': {
    put: {
      tags: ['Authentication'],
      operationId: 'updatePreferences',
      summary: 'Save own interface language',
      description:
        'Stores the chosen UI language in the session owner profile and repeats it in the `dcs_language` cookie, so the next document (including a fresh device after login) is rendered in it. Requires a session; rate-limited like other auth mutations.',
      requestBody: jsonBody(ref('LanguagePreference')),
      responses: {
        200: jsonResponse('Language saved.', ref('LanguagePreferenceResult')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('User not found.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/totp/setup': {
    post: {
      tags: ['Authentication'],
      operationId: 'setupTotp',
      summary: 'Start TOTP enrollment',
      description:
        'Requires the current password and returns the base32 secret and `otpauth://` URI exactly once. Answers `503 totp_unavailable` when `DCS_TOTP_KEY` is not configured.',
      requestBody: jsonBody(ref('TotpSetupRequest')),
      responses: {
        200: jsonResponse('Secret generated.', ref('TotpSetupResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Current password is incorrect.'),
        409: errorResponse('Two-factor authentication is already enabled.'),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('DCS_TOTP_KEY is not configured.'),
      },
    },
  },
  '/api/auth/totp/enable': {
    post: {
      tags: ['Authentication'],
      operationId: 'enableTotp',
      summary: 'Confirm TOTP and get backup codes',
      description:
        'Verifies the current code, enables the second factor and returns ten one-time backup codes exactly once. Other sessions are revoked.',
      requestBody: jsonBody(ref('TotpCodeRequest')),
      responses: {
        200: jsonResponse(
          'Two-factor authentication enabled.',
          ref('TotpBackupCodesResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Invalid two-factor code.'),
        409: errorResponse('Start the setup first.'),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('DCS_TOTP_KEY is not configured.'),
      },
    },
  },
  '/api/auth/totp/disable': {
    post: {
      tags: ['Authentication'],
      operationId: 'disableTotp',
      summary: 'Disable TOTP',
      description:
        'Requires the current password and a valid TOTP or backup code; revokes other sessions.',
      requestBody: jsonBody(ref('TotpDisableRequest')),
      responses: {
        200: jsonResponse(
          'Two-factor authentication disabled.',
          ref('SimpleSuccess'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Invalid password or two-factor code.'),
        409: errorResponse('Two-factor authentication is not enabled.'),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('DCS_TOTP_KEY is not configured.'),
      },
    },
  },
  '/api/auth/totp/backup-codes': {
    post: {
      tags: ['Authentication'],
      operationId: 'regenerateTotpBackupCodes',
      summary: 'Regenerate backup codes',
      description:
        'Requires the current password and replaces all existing backup codes.',
      requestBody: jsonBody(ref('TotpBackupCodesRequest')),
      responses: {
        200: jsonResponse('New backup codes.', ref('TotpBackupCodesResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Current password is incorrect.'),
        409: errorResponse('Two-factor authentication is not enabled.'),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('DCS_TOTP_KEY is not configured.'),
      },
    },
  },
  '/api/auth/2fa/request': {
    post: {
      tags: ['Authentication'],
      operationId: 'requestSecondFactorCode',
      summary: 'Send a sign-in code by email',
      description:
        'Second step of the two-factor sign-in. Requires the `dcs_2fa` challenge cookie issued by `POST /api/auth` after a correct password; the uid comes only from that cookie. Sends a six-digit code that lives 10 minutes, works once and is stored only as an HMAC hash. Rate limited: one send per 60 seconds, 5 per 15 minutes and 5 per day per account, 20 per hour per IP. The full address never leaves the server — the response names `a***@domain`.',
      security: [],
      requestBody: jsonBody(ref('TwoFactorCodeRequest')),
      responses: {
        200: jsonResponse(
          'Code queued for delivery.',
          ref('TwoFactorCodeSentResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: errorResponse(
          'No live challenge: sign in with the password again (`reason: challenge_required`).',
        ),
        403: errorResponse(
          'Account is blocked, or email sign-in is not enabled (`reason: method_unavailable`).',
        ),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse(
          'The mail channel is not available (`reason: mail_unavailable`).',
        ),
      },
    },
  },
  '/api/auth/2fa/verify': {
    post: {
      tags: ['Authentication'],
      operationId: 'verifySecondFactor',
      summary: 'Finish the two-factor sign-in',
      description:
        'Second step: checks the TOTP or email code against the uid from the `dcs_2fa` challenge cookie and only then sets the session cookie. The challenge is single-use and lives five minutes; a successful code is consumed. An email code can be tried five times, then it is deleted. Rate limited to 10 attempts per 15 minutes per account and 30 per IP.',
      security: [],
      requestBody: jsonBody(ref('TwoFactorVerifyRequest')),
      responses: {
        200: {
          ...jsonResponse('Session cookie set.', ref('AuthSessionResponse')),
          headers: {
            'Set-Cookie': {
              description:
                '`__Host-dcs_session` in production; the `dcs_2fa` challenge cookie is cleared in the same response.',
              schema: { type: 'string' },
            },
          },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        401: errorResponse(
          'No live challenge, a wrong code (`totp_invalid`, `email_otp_invalid`) or an expired code (`email_otp_expired`).',
        ),
        403: errorResponse(
          'Method unavailable, account blocked, or the current privacy policy has not been accepted (`privacy_consent_required`).',
        ),
        429: errorResponse(
          'Too many attempts, or the code was deleted after five wrong ones (`email_otp_too_many_attempts`).',
        ),
        503: errorResponse('`DCS_TOTP_KEY` is not configured.'),
      },
    },
  },
  '/api/auth/email-otp': {
    post: {
      tags: ['Authentication'],
      operationId: 'enableEmailOtp',
      summary: 'Enable sign-in codes by email',
      description:
        'Requires the current password and, when TOTP is enabled, a valid TOTP or backup code. Needs a verified contact address that is not bounced, no pending address change, and a ready mail channel. Enabling alone is enough: TOTP is not a precondition, but losing the mailbox may then require the recovery phrase. Other sessions are revoked; the owner receives a security notice.',
      requestBody: jsonBody(ref('EmailOtpToggleRequest')),
      responses: {
        200: jsonResponse('Email sign-in codes enabled.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Wrong password or code, no verified address, the address bounced, or the mail channel is off (`mail_unavailable`).',
        ),
        409: errorResponse('Already enabled.'),
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('Mail channel is not available.'),
      },
    },
    delete: {
      tags: ['Authentication'],
      operationId: 'disableEmailOtp',
      summary: 'Disable sign-in codes by email',
      description:
        'Requires the current password and, when TOTP is enabled, a valid code. Pending sign-in codes are revoked and other sessions are ended; TOTP and backup codes keep working.',
      requestBody: jsonBody(ref('EmailOtpToggleRequest')),
      responses: {
        200: jsonResponse(
          'Email sign-in codes disabled.',
          ref('SimpleSuccess'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Wrong password or code.'),
        409: errorResponse('Not enabled.'),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
  '/api/auth/recover': {
    post: {
      tags: ['Authentication'],
      operationId: 'recoverPassword',
      summary: 'Reset a password with a recovery token',
      description:
        'Legacy alias of POST /api/auth/recover/update: a single-use token from POST /api/auth/recover/verify is required. The old `username` + three-word contract is gone — words from character sheets do not prove account ownership.',
      security: [],
      requestBody: jsonBody(ref('RecoveryRequest')),
      responses: {
        200: jsonResponse('Password reset.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: errorResponse('Missing, expired or already used recovery token.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/recover/verify': {
    post: {
      tags: ['Authentication'],
      operationId: 'verifyRecovery',
      summary: 'Verify the recovery phrase and get a single-use token',
      description:
        'Compares the whole phrase (case and extra spaces ignored, word order enforced) and returns a single-use token. No session cookie is set: only POST /api/auth/recover/update can change the credentials. Failures share one status and text so the response does not reveal whether the account exists.',
      security: [],
      requestBody: jsonBody(ref('RecoveryVerifyRequest')),
      responses: {
        200: jsonResponse(
          'Phrase accepted, token issued.',
          ref('RecoveryVerifyResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/recover/update': {
    post: {
      tags: ['Authentication'],
      operationId: 'updateRecoveryCredentials',
      summary: 'Set a new password and recovery phrase with a token',
      security: [],
      requestBody: jsonBody(ref('RecoveryUpdateRequest')),
      responses: {
        200: jsonResponse('Credentials updated.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: errorResponse('Missing, expired or already used recovery token.'),
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/email/status': {
    get: {
      tags: ['Authentication'],
      operationId: 'emailStatus',
      summary: 'Public mail-channel status',
      description:
        'Two flags for the sign-in page: whether mail is enabled in the instance config and whether its configuration is complete. No addresses or secrets.',
      security: [],
      responses: {
        200: jsonResponse('Mail channel status.', ref('EmailStatusResponse')),
      },
    },
  },
  '/api/auth/recover/email/request': {
    post: {
      tags: ['Authentication'],
      operationId: 'requestEmailPasswordReset',
      summary: 'Request a password reset by email',
      description:
        'Finds the account by login, then by the verified email index, and queues a single-use 30-minute reset link when the account is not blocked and its address is verified. The answer is always the same. Limited to 3 requests per hour per identifier hash and 10 per hour per IP; 503 when mail is off.',
      security: [],
      requestBody: jsonBody(ref('EmailResetRequest')),
      responses: {
        200: jsonResponse('Neutral acknowledgement.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/recover/email/confirm': {
    post: {
      tags: ['Authentication'],
      operationId: 'confirmEmailPasswordReset',
      summary: 'Set a new password with an email reset token',
      description:
        'Exchanges the single-use token for a new password, removes TOTP and backup codes, revokes every session and recovery/email token, and does not create a session. The answer is 400 `invalid_token` for missing, expired or used links.',
      security: [],
      requestBody: jsonBody(ref('EmailResetConfirmRequest')),
      responses: {
        200: jsonResponse('Password changed.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/email/verify/request': {
    post: {
      tags: ['Authentication'],
      operationId: 'requestEmailVerification',
      summary: 'Send an address verification email',
      description:
        'Sends a single-use link to `pendingContactEmail` or `contactEmail`. One letter per 60 seconds, five per 15 minutes and five per day per account, twenty per hour per IP; a new request revokes the previous token. Answers 503 `mail_disabled` / `mail_unavailable` when the channel is off.',
      responses: {
        200: jsonResponse(
          'Verification email queued.',
          ref('EmailVerifyQueued'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/email/verify/confirm': {
    post: {
      tags: ['Authentication'],
      operationId: 'confirmEmailVerification',
      summary: 'Confirm an address with a single-use token',
      description:
        'Exchanges the token for a verified `contactEmail` and updates the unique email index. The token is burned; a link whose address changed no longer works. No session is created.',
      security: [],
      requestBody: jsonBody(ref('EmailVerifyConfirmRequest')),
      responses: {
        200: jsonResponse('Address confirmed.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        409: { $ref: '#/components/responses/Conflict' },
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/email/add': {
    post: {
      tags: ['Authentication'],
      operationId: 'addEmail',
      summary: 'Add a mail contact without changing the login',
      description:
        'Puts an address into `pendingContactEmail` and sends the verification link; the login and sign-in do not change. Requires the current password and, when enabled, a two-factor code. A verified address of another account answers `409 email_unavailable`; an account that already has a contact answers `409 email_exists`. The same 60-second / 5-per-15-minutes / 5-per-day limits as the verification request apply.',
      requestBody: jsonBody(ref('EmailAddRequest')),
      responses: {
        200: jsonResponse(
          'Verification email queued.',
          ref('EmailVerifyQueued'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        409: { $ref: '#/components/responses/Conflict' },
        429: { $ref: '#/components/responses/RateLimited' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/auth/email/remove': {
    post: {
      tags: ['Authentication'],
      operationId: 'removeEmail',
      summary: 'Remove the mail contact',
      description:
        'Clears `contactEmail`, pending fields, the email index, tokens and queued letters. Requires the current password and, when enabled, a current two-factor code. Works even when mail is disabled: this is a data-deletion right.',
      requestBody: jsonBody(ref('EmailRemoveRequest')),
      responses: {
        200: jsonResponse('Email removed.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        429: { $ref: '#/components/responses/RateLimited' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
};
