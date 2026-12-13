/** EN-словарь домена «settings»: ключи/значения перенесены из монолита без изменений. */
export const enSettings = {
  'settings.addRecoveryPhrase': 'Add Recovery Phrase',
  'settings.title': 'Settings',
  'settings.profileSettingsDesc': 'Profile, security and appearance.',
  'settings.profileSettings': 'Profile Settings',
  'settings.tabAccount': 'Account',
  'settings.tabSecurity': 'Sign-in & security',
  'settings.tabInterface': 'Interface',
  'settings.tabDanger': 'Danger zone',
  'settings.accessLockedTitle': 'Access locked',
  'settings.accessLockedDesc':
    'Confirm your identity once to change email, password, 2FA and login for 10 minutes.',
  'settings.accessLockedAction': 'Confirm identity',
  'settings.accessBadgeRequired': 'confirmation required',
  'settings.accessUnlockedTitle': 'Access confirmed',
  'settings.accessUnlockedDesc':
    'No password until {time}. The window is not extended by actions.',
  'settings.accessBadgeUntil': 'until {time}',
  'settings.accessBadgeRemaining': 'left {time}',
  'settings.accessUnlockedAction': 'Lock',
  'settings.accessExpiredTitle': 'Confirmation expired',
  'settings.accessExpiredDesc': '10 minutes passed. Confirm again to continue.',
  'settings.accessBadgeExpired': 'expired',
  'settings.accessExpiredAction': 'Confirm again',
  'settings.accessHint':
    'The panel stays under the tabs. Locking it closes the window immediately.',
  'settings.accessLoadError': 'Could not read the access state.',
  'settings.reauthTitle': 'Confirm your identity',
  'settings.reauthDescription':
    'Once for 10 minutes. Password and app code protect email, password, 2FA and login changes.',
  'settings.reauthPassword': 'Current password',
  'settings.reauthCode': 'App code',
  'settings.reauthCodeHint':
    'TOTP is enabled, so the code is required. A backup code also works.',
  'settings.reauthSubmit': 'Confirm for 10 minutes',
  'settings.reauthInvalidPassword': 'Incorrect password.',
  'settings.reauthTotpInvalid': 'The code did not match.',
  'settings.reauthTotpUnavailable':
    'Two-factor authentication is temporarily unavailable.',
  'settings.reauthRateLimited': 'Too many attempts. Try again in {seconds} s.',
  'settings.reauthFailed': 'Could not confirm identity.',
  'settings.reauthLocked': 'Access locked. Confirm again to continue.',
  'settings.generalInformation': 'General Information',
  'settings.updateYourDisplayNameAndLogin':
    'Update your display name and login',
  'settings.twoFactor': 'Two-factor authentication',
  'settings.twoFactorDesc':
    'Require a code from an authenticator app in addition to your password.',
  'settings.twoFactorEnabled': 'Enabled',
  'settings.twoFactorDisabled': 'Not enabled',
  'settings.twoFactorSetup': 'Set up two-factor authentication',
  'settings.twoFactorQrAlt': 'QR code for the authenticator app',
  'settings.twoFactorQrHint':
    'Scan this code with your authenticator app. If scanning fails, enter the secret below.',
  'settings.twoFactorSecretHint':
    'Add this secret to your authenticator app, then enter the current code.',
  'settings.twoFactorEnable': 'Enable',
  'settings.twoFactorDisable': 'Disable',
  'settings.twoFactorRegenerate': 'New backup codes',
  'settings.twoFactorBackupCodes': 'Backup codes (shown once)',
  'settings.twoFactorBackupHint':
    'Store them offline: each code works once if you lose the device.',
  'settings.twoFactorUnavailable':
    'Two-factor authentication is not configured on this installation.',
  'settings.twoFactorInvalid': 'The code did not match.',
  'settings.twoFactorRequired': 'Enter your password and a current code.',
  'settings.secondFactorTitle': 'Confirmation methods',
  'settings.secondFactorDesc':
    'What confirms a sign-in after the password: an app or a code by email.',
  'settings.secondFactorEnabledStatus': 'On',
  'settings.secondFactorDisabledStatus': 'Off',
  'settings.secondFactorAppRow': 'App code',
  'settings.secondFactorEmailRow': 'Email code',
  'settings.secondFactorEmailAddress': 'Email: {email}',
  'settings.secondFactorEmailHint':
    'Email is the backup method. If the mailbox is unavailable, use the app code or a backup code.',
  'settings.secondFactorEmailOnlyWarning':
    'Email is the only second factor. If you lose access to the mailbox, only the recovery phrase will get you back in.',
  'settings.secondFactorEmailNeedContact':
    'Add and confirm an email address first.',
  'settings.secondFactorEmailPending':
    'The email change is not finished: confirm the new address before enabling email codes.',
  'settings.secondFactorMailOff':
    'Email is disabled on this installation, so email codes are unavailable.',
  'settings.secondFactorEmailEnable': 'Enable email codes',
  'settings.secondFactorEmailDisable': 'Disable email codes',
  'settings.secondFactorEmailOn': 'Email codes enabled.',
  'settings.secondFactorEmailOff': 'Email codes disabled.',
  'settings.secondFactorEmailFailed': 'Failed to change the method.',
  'settings.secondFactorCodeLabel': 'App code',
  'settings.secondFactorCodePlaceholder': '6 digits or a backup code',
  'settings.security': 'Security',
  'settings.updatePasswordAndRecovery':
    'Update your password and recovery phrase.',
  'settings.leaveBlankToKeepCurrent': 'Leave blank to keep current password',
  'settings.updateRecoveryPhrase': 'Enter new recovery phrase',
  'settings.currentPassword': 'Current password',
  'settings.currentPasswordPlaceholder': 'Enter your current password',
  'settings.currentPasswordHint':
    'Required to change the password or the recovery phrase.',
  'settings.currentPasswordRequired':
    'Enter your current password to change the password or recovery phrase.',
  'settings.saved': 'Settings saved successfully!',
  'settings.saveFailed': 'Failed to save settings.',
  'settings.displaySettings': 'Display Settings',
  'settings.adjustUiAppearance': 'Adjust font and UI scale settings',
  'settings.fontSize': 'Font Size',
  'settings.minFontSizeWarning':
    'Minimum font size is 8pt (10.67px). Changes apply instantly.',
  'settings.uiScale': 'UI Scale',
  'settings.uiScaleWarning':
    'Scale ranges from 50% to 150%. Changes apply instantly.',
  'settings.keepScreenAwake': 'Keep the screen on',
  'settings.keepScreenAwakeHint':
    'Prevents the device from turning the screen off while the app is open (supported browsers only).',
  'settings.keepScreenAwakeUnsupported':
    'This browser does not support keeping the screen on.',
  'settings.keepScreenAwakeError':
    'The browser refused to keep the screen on. Check the site permissions.',
  'settings.gameThemeTitle': 'Game theme',
  'settings.gameThemeDescription':
    "The games' built-in colors and font instead of the site theme.",
  'settings.gameThemeToggle': "Use the games' theme",
  'settings.gameThemeHint':
    'Applies to every game at once, and only where an admin has allowed the game theme. Off by default.',
  'settings.resetToDefaults': 'Reset to defaults',
  'settings.sessionsTitle': 'Sessions',
  'settings.sessionsDescription':
    'Sign out of the account on every device where it is still open. Useful when a device is lost or a password may have leaked.',
  'settings.signOutEverywhere': 'Sign out everywhere',
  'settings.signOutEverywhereTitle': 'End all sessions?',
  'settings.signOutEverywhereDescription':
    'Every session of this account will be ended, including this one. You can sign in again with your password.',
  'settings.signOutEverywhereFailed':
    'Could not end the sessions on the server. Check the connection and try again.',
  'settings.dangerZone': 'Danger zone',
  'settings.dangerZoneDescription':
    'Irreversible actions. Read the warning carefully before continuing.',
  'settings.deleteAccount': 'Delete Account',
  'settings.deleteAccountDescription':
    'Permanently delete your profile and all of your character sheets.',
  'settings.deleteAccountConfirmTitle': 'Delete your account?',
  'settings.deleteAccountIrreversible':
    'This action cannot be undone. Your account will be permanently deleted.',
  'settings.deleteAccountWarning':
    'Your profile, every character sheet and the recovery phrase of this account will be erased. The login will become free again, and a new account registered under it will receive a new identifier. Right after deletion the account is gone, while the sheets and the profile go to a service trash for 14 days and are then destroyed. Only the operator can restore the account, and only within those 14 days.',
  'settings.deleteAccountPasswordLabel': 'Confirm your password',
  'settings.deleteAccountPasswordPlaceholder': 'Enter your current password',
  'settings.deleteAccountTotpHint':
    'A current app or backup code is required even when the access panel is green.',
  'settings.deleteAccountPasswordHint':
    'Enter your current password to confirm that this is your account.',
  'settings.deleteAccountConfirmAction': 'Delete Account Permanently',
  'settings.deleteAccountDeleting': 'Deleting...',
  'settings.deleteAccountFailed': 'Failed to delete the account.',
  'settings.deleteAccountIncorrectPassword':
    'Incorrect password. The account was not deleted.',
  'settings.deleteAccountPasswordRequired': 'Enter your password to confirm.',
  'settings.decreaseTextSize': 'Decrease text size',
  'settings.increaseTextSize': 'Increase text size',
  'settings.decreaseUiScale': 'Decrease UI scale',
  'settings.increaseUiScale': 'Increase UI scale',
  'settings.usernamePlaceholder': 'e.g. DungeonMaster',
  'settings.emailPlaceholder': 'e.g. user@example.com',
  'settings.role': 'Role',
  'settings.email': 'Email',
  'settings.emailDesc':
    'Mail contact for verification, password reset and security notices. It is not a sign-in method.',
  'settings.emailVerified': 'Verified',
  'settings.emailUnverified': 'Not verified',
  'settings.emailBounced': 'Delivery failed for this address',
  'settings.emailDisabled': 'Mail is disabled on this instance.',
  'settings.emailUnavailable':
    'Mail is unavailable: the instance configuration is incomplete.',
  'settings.emailNoAddress': 'No email address',
  'settings.emailNoAddressHint':
    'The contact appears from an email login, or you can add an address below and confirm it.',
  'settings.emailPending': 'Pending confirmation',
  'settings.confirmEmail': 'Confirm email',
  'settings.resendEmail': 'Send again',
  'settings.emailSent':
    'Verification email sent. The link is valid for 24 hours.',
  'settings.emailRequestFailed': 'Could not send the email. Try again later.',
  'settings.removeEmail': 'Remove email',
  'settings.removeEmailHint':
    'Confirms your identity in the access dialog when the window is locked.',
  'settings.removeEmailConfirm': 'Remove the mail contact and queued letters?',
  'settings.removeEmailPassword': 'Current password',
  'settings.removeEmailCode': 'Two-factor code',
  'settings.emailRemoved': 'Email removed.',
  'settings.emailRemoveFailed': 'Could not remove the email. Try again.',
  'settings.emailBanner':
    'Confirm your email to enable password recovery and security notices.',
  'settings.emailChangeTotp':
    'Two-factor code (required when changing an email login)',
  'settings.emailChangeHint':
    'Changing a login to or from an email asks for confirmation in the access dialog.',
  'settings.addEmail': 'Add email',
  'settings.addEmailHint':
    'Add a contact without changing the login. It still needs email confirmation; the access dialog opens if the window is locked.',
  'settings.emailInput': 'Email address',
  'settings.emailAdded': 'Verification email sent to the new address.',
  'settings.emailAddFailed': 'Could not add the address. Try again.',
  'settings.emailAddInvalidPassword':
    'The current password did not match. Check the keyboard layout and Caps Lock.',
  'settings.emailAddTotpInvalid':
    'The app code did not match. Enter a new or a backup code.',
  'settings.emailAddTotpUnavailable':
    'Two-factor authentication is temporarily unavailable. Try again later.',
  'settings.emailAddRateLimited': 'Too many attempts. Try again in {seconds}s.',
  'settings.emailAddAddressTaken':
    'This address is already taken or unavailable. Enter another one.',
  'settings.emailAddExists':
    'The account already has an email. Remove the current one first.',
  'settings.emailAddMailFailed':
    'The letter was not sent. The address is saved; try again.',
  'settings.emailAddInvalidAddress': 'Check the address: it looks like a typo.',
  'settings.resendEmailHint':
    'Did not arrive? Send a new link after the countdown; a repeated request revokes the previous link.',
  'settings.changeEmail': 'Change email',
  'settings.twoFactorShowSecret': 'Show secret and link',
  'settings.twoFactorHideSecret': 'Hide secret',
  'settings.twoFactorCopyHint':
    'Tap the secret or the link to copy it to the clipboard.',
  'settings.twoFactorSecretCopied': 'Secret copied.',
  'settings.twoFactorLinkCopied': 'Link copied.',
  'settings.twoFactorCopyFailed': 'Could not copy. Select the text manually.',
} satisfies Record<string, string>;
