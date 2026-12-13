/** EN-словарь домена «auth»: ключи/значения перенесены из монолита без изменений. */
export const enAuth = {
  'auth.saveAndContinue': 'Save & Continue',
  'auth.changeRecoveryPhrase': 'Change Recovery Phrase',
  'auth.phraseDesc':
    'This phrase is used to recover your account if you forget your password. Use at least 6 words or 24 characters (e.g., "french butter dragon silver ember frost").',
  'auth.enterRecoveryPhrase': 'Enter your recovery phrase',
  'auth.phraseMinLength':
    'Recovery phrase must be at least 6 words or 24 characters (max 256).',
  'auth.phrasePolicy': 'Use at least 6 words or 24 characters (max 256).',
  'auth.phraseUpdateFailed': 'Failed to update phrase.',
  'auth.totpCode': 'Two-factor code',
  'auth.totpCodePlaceholder': '6 digits or a backup code',
  'auth.totpRequired': 'Enter the code from your authenticator app.',
  'auth.totpInvalid': 'The code did not match. Try the next code.',
  'auth.totpUnavailable':
    'Two-factor authentication is temporarily unavailable. Contact the administrator.',
  'auth.twoFactorTitle': 'Confirm your sign-in',
  'auth.twoFactorChoose': 'How do you want to confirm?',
  'auth.twoFactorApp': 'App code',
  'auth.twoFactorEmail': 'Email code',
  'auth.twoFactorCodeLabel': 'Confirmation code',
  'auth.twoFactorSendCode': 'Send code',
  'auth.twoFactorResend': 'Send again',
  'auth.twoFactorResendIn': 'Send again in {seconds}s',
  'auth.twoFactorSentTo': 'Code sent to {email}',
  'auth.twoFactorVerify': 'Confirm',
  'auth.twoFactorExpired': 'The sign-in confirmation expired. Sign in again.',
  'auth.twoFactorInvalid': 'The code did not match.',
  'auth.twoFactorCodeExpired': 'The code expired. Request a new one.',
  'auth.twoFactorTooMany': 'Too many attempts. Request a new code.',
  'auth.twoFactorMailOff': 'Email is unavailable. Use the app code.',
  'auth.twoFactorBack': 'Back to password',
  'auth.twoFactorAnotherMethod': 'Another method',
  'auth.twoFactorRecoveryHint': 'Trouble signing in? Use your recovery phrase',
  'auth.currentPassword': 'Current password',
  'auth.currentPasswordPlaceholder': 'Enter your current password',
  'auth.currentPasswordRequired':
    'Enter your current password to set a recovery phrase.',
  'auth.savePhrase': 'Save Phrase',
  'auth.login': 'Login',
  'auth.phrase': 'New Recovery Phrase',
  'auth.changeWarning':
    'Changing your login will update your account identifier. Make sure to remember it.',
  'auth.loginRegister': 'Login / Register',
  'auth.brandTagline': 'Digital character sheets for tabletop RPGs',
  'auth.loginTitle': 'Welcome Back',
  'auth.loginDesc': 'Sign in to an existing account.',
  'auth.recoverTitle': 'Recover Account',
  'auth.recoverDesc':
    'Prove account ownership with your recovery phrase: the server issues a single-use code for changing the password.',
  'auth.registerTitle': 'Create Account',
  'auth.registerDesc':
    'Pick a login, a display name and a memorable recovery phrase.',
  'auth.usernameOrEmail': 'Username or Email',
  'auth.usernamePlaceholder': 'you@example.com or username',
  'auth.accountUsernameOrEmail': 'Account Username or Email',
  'auth.password': 'Password',
  'auth.passwordPlaceholder': '••••••••',
  'auth.forgotPassword': 'Forgot password?',
  'auth.signIn': 'Sign In',
  'auth.signingIn': 'Signing in...',
  'auth.createAccount': 'Create Account',
  'auth.createAndSignIn': 'Create Account & Sign In',
  'auth.registrationClosed': 'Registration of new accounts is closed.',
  'auth.registrationClosedHint':
    'Signing in to an existing account works as usual.',
  'auth.loginRestricted':
    'Sign-in is temporarily limited to administrators and testers.',
  'auth.preConsentHint':
    'Accepting the new version is optional: you can download your data or delete the account — neither requires consent.',
  'auth.preConsentExport': 'Download my data',
  'auth.preConsentDelete': 'Delete account',
  'auth.preConsentDeleteSure': 'Delete permanently?',
  'auth.preConsentDeleted': 'The account and its data are deleted.',
  'auth.preConsentFailed':
    'That did not work. Check the password and try again.',
  'auth.preConsentAlreadyAccepted':
    'The policy is already accepted — just sign in the usual way.',
  'auth.preConsentServerError':
    'The server could not assemble the export. Write to the operator — your data is safe.',
  'auth.consentLabel': 'I accept',
  'auth.consentLink': 'the privacy policy',
  'auth.consentTermsLink': 'the terms of use',
  'auth.consentJoin': 'and',
  'auth.consentRevisions': 'Revisions: terms {terms} · policy {privacy}',
  'auth.consentRequired': 'Accept the privacy policy to create an account.',
  'auth.consentRequiredLogin': 'Accept the current privacy policy to sign in.',
  'auth.consentVersionMismatch':
    'The policy changed while this page was open. Reload the page and try again.',
  'auth.creatingAccount': 'Creating account...',
  'auth.displayName': 'Display Name',
  'auth.displayNamePlaceholder': 'e.g., Aria the Bard',
  'auth.recoveryPhraseLabel': 'Recovery Phrase',
  'auth.recoveryPhrasePlaceholder': 'e.g., french butter',
  'auth.recoveryPhraseHint':
    'At least 6 words or 24 characters. Remember it — it is the only way to recover your account.',
  'auth.yourRecoveryPhrase': 'Your Recovery Phrase',
  'auth.phraseMatchHint':
    'Case does not matter, but every word and its order must match the original phrase.',
  'auth.verifyContinue': 'Verify & Continue',
  'auth.verifying': 'Verifying...',
  'auth.backToLogin': 'Back to login',
  'auth.localDataNote':
    'Self-hosted on your infrastructure — all data stays on your server.',
  'auth.enterUsernamePassword':
    'Please enter both username/email and password.',
  'auth.fillAllFields': 'Please fill in all fields.',
  'auth.authPhraseMinLength':
    'Recovery phrase must be at least 6 words or 24 characters (max 256).',
  'auth.noAccountFound':
    'No account found with this login. Create an account first.',
  'auth.accountExists':
    'An account with this login already exists. Sign in instead.',
  'auth.invalidCredentials': 'Invalid login or password.',
  'auth.incorrectPassword': 'Incorrect password.',
  'auth.loginFailed': 'Login failed.',
  'auth.registrationFailed': 'Registration failed.',
  'auth.checkingAccount': 'Checking account...',
  'auth.connectFailed': 'Failed to connect to server.',
  'auth.genericError': 'An unexpected error occurred.',
  'auth.accountBlocked': 'This account is blocked by an administrator.',
  'auth.recoveryFailed': 'The login or recovery phrase did not match.',
  'auth.recoveryRateLimited': 'Too many attempts. Try again later.',
  'auth.recoveryTokenInvalid':
    'The recovery code has expired. Verify the phrase again.',
  'auth.recoverySuccess':
    'Credentials updated. Sign in with your new password.',
  'auth.phraseExample': 'e.g., french butter dragon silver ember frost',
  'auth.secureAccountTitle': 'Secure Your Account',
  'auth.secureAccountDesc':
    'Welcome! Please set up a recovery phrase to secure your account in case you forget your password.',
  'auth.resetCredentialsTitle': 'Reset Credentials',
  'auth.resetCredentialsDesc':
    'You have successfully verified your identity. Please set a new password and a new recovery phrase to complete the process.',
  'auth.phraseHint':
    'Make it memorable! You can use the same phrase as before if you wish.',
  'auth.credentialsUpdateFailed': 'Failed to update credentials.',
  'auth.verifyEmail.title': 'Email confirmation',
  'auth.verifyEmail.verifying': 'Confirming the address…',
  'auth.verifyEmail.success':
    'Email confirmed. Password reset and security notices are now available.',
  'auth.verifyEmail.invalid': 'The link is invalid or incomplete.',
  'auth.verifyEmail.expired':
    'The link has expired. Request a new one in settings.',
  'auth.verifyEmail.used': 'The link has already been used.',
  'auth.verifyEmail.changed':
    'The address changed after this link was sent. Request a new one in settings.',
  'auth.verifyEmail.unavailable':
    'Email confirmation is unavailable on this instance.',
  'auth.verifyEmail.confirmButton': 'Confirm email',
  'auth.verifyEmail.goToSettings': 'Open settings',
  'auth.verifyEmail.ready': 'Press the button to confirm this address.',
  'auth.resetByEmail': 'Reset by email',
  'auth.resetEmailTitle': 'Reset password',
  'auth.resetEmailRequestDesc':
    'Enter the login or the confirmed email address. The answer is the same whether the account exists or not.',
  'auth.resetEmailRequestButton': 'Send reset link',
  'auth.resetEmailSent':
    'If an account with a confirmed email exists, a reset link has been sent.',
  'auth.resetEmailUnavailable':
    'Password reset by email is unavailable on this instance.',
  'auth.resetEmailNewPassword': 'New password',
  'auth.resetEmailConfirmPassword': 'Repeat new password',
  'auth.resetEmailMismatch': 'The passwords do not match.',
  'auth.resetEmailSubmit': 'Set new password',
  'auth.resetEmailDone':
    'Password changed. Two-factor authentication and backup codes were disabled. Sign in with the new password; enable 2FA again in settings.',
  'auth.resetEmailInvalid':
    'This link is invalid or has expired. Request a new one.',
  'auth.resetEmailRateLimited': 'Too many attempts. Try again in {seconds}s.',
  'auth.resetEmailRequestFailed':
    'Could not send the reset email. Check the connection and try again.',
  'auth.resetEmailConfirmFailed':
    'Could not change the password. Check the connection and try again.',
  'auth.resetEmailBackToLogin': 'Back to sign-in',
} satisfies Record<string, string>;
