/** EN-словарь домена «transfer»: ключи/значения перенесены из монолита без изменений. */
export const enTransfer = {
  'share.button': 'Share read-only link',
  'share.dialogTitle': 'Read-only link',
  'share.dialogDescription':
    'Anyone with this link can view the sheet without signing in. Editing stays with you.',
  'share.create': 'Create link',
  'share.regenerate': 'Issue a new link',
  'share.revoke': 'Revoke link',
  'share.revokeConfirmTitle': 'Revoke the link?',
  'share.revokeConfirmDesc':
    'The old URL will stop working immediately. You can issue a new link later.',
  'share.regenerateConfirmTitle': 'Issue a new link?',
  'share.regenerateConfirmDesc':
    'The current URL will stop working immediately. Copy the new link after it is created.',
  'share.copy': 'Copy link',
  'share.copied': 'Link copied',
  'share.copyFailed': 'Could not copy the link. Select it manually.',
  'share.statusActive': 'Active',
  'share.statusInactive': 'No active link',
  'share.active': 'The link is active.',
  'share.noActive': 'There is no active link yet.',
  'share.createdAt': 'Created',
  'share.expiresAt': 'Expires',
  'share.expiryLabel': 'Lifetime',
  'share.expires7': '7 days',
  'share.expires30': '30 days',
  'share.expires90': '90 days',
  'share.expiresNever': 'Until revoked',
  'share.linkOnce':
    'The link is shown only once. If you lose it, issue a new one — the old link will stop working.',
  'share.includeHistory': 'Show the change history',
  'share.includeHistoryHint':
    'The guest will see old values of the sections you allow, including text that is no longer on the current sheet.',
  'share.historyIncluded': 'History is included in this link.',
  'share.historyNotIncluded': 'History is not included in this link.',
  'share.sheetTab': 'Sheet',
  'share.historyTab': 'History',
  'share.historyReadOnly':
    'Read-only change log. This is not a backup and cannot be rolled back.',
  'share.warning':
    'The link always shows the sheet itself. Choose below which extra sections the guest may see; everything else is removed before the page is rendered.',
  'share.readOnlyTitle': 'Read-only view',
  'share.readOnlyHint':
    'You are viewing a shared character sheet. Changes are not saved.',
  'share.ownerName': 'Sheet owner',
  'share.invalidTitle': 'Link is invalid',
  'share.invalidDesc':
    'This link is unknown, expired or revoked. Ask the owner for a new one.',
  'share.loadError': 'Failed to load the link status.',
  'share.createError': 'Failed to create the link.',
  'share.revokeError': 'Failed to revoke the link.',
  'share.expiryError': 'Choose a valid lifetime.',
  'share.permissionsTitle': 'What the guest can see',
  'share.permissionsHint':
    'The base sheet is always visible. Turn off anything that should stay private; the data is not sent to the guest at all.',
  'share.permissionNotes': 'Notes',
  'share.permissionNotesHint': 'The Notes dialog and every extra note tab.',
  'share.permissionSheetNotes': 'Notes on the sheet',
  'share.permissionSheetNotesHint':
    'Inline notes on items, resources, stats and other sheet entries.',
  'share.permissionBackstory': 'Backstory',
  'share.permissionBackstoryHint':
    'The backstory text and its view button or accordion.',
  'share.permissionQuests': 'Quest journal',
  'share.permissionQuestsHint':
    'The read-only quest journal with objectives, rewards and notes.',
  'share.savePermissions': 'Save access',
  'share.permissionsSaved': 'Access updated.',
  'share.permissionsError': 'Choose valid access settings.',
  'share.updateError': 'Failed to update the link settings.',
  'share.notActiveError': 'The link is no longer active. Issue a new one.',
} satisfies Record<string, string>;
