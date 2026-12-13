/** EN-словарь домена «history»: ключи/значения перенесены из монолита без изменений. */
export const enHistory = {
  'history.backToSheet': 'Back to sheet',
  'history.title': 'Change history',
  'history.diffSkipped': 'unchanged lines',
  'history.diffTruncated':
    'The text is too long; showing it in full instead of a line diff.',
  'history.subtitle': 'What changed on this sheet, session by session.',
  'history.button': 'History',
  'history.empty': 'No changes yet',
  'history.emptyHint':
    'The log starts with the first save after the feature was enabled.',
  'history.loadError': 'Failed to load the change history.',
  'history.clear': 'Clear history',
  'history.clearConfirmTitle': 'Clear the change history?',
  'history.clearConfirmDesc':
    'This cannot be undone. The character sheet itself is not affected.',
  'history.clearError': 'Failed to clear the history.',
  'history.cleared': 'History cleared.',
  'history.totalRevisions': 'Revisions',
  'history.totalSessions': 'Sessions',
  'history.oldestLabel': 'Oldest change',
  'history.truncatedNotice':
    'Older revisions were removed by the storage limit.',
  'history.notBackup':
    'This is a change log, not a backup. Full backups are copies of the data directory.',
  'history.showMore': 'Show more',
  'history.noMore': 'No more changes',
  'history.tooManyChanges': 'Too many changes to show one by one',
  'history.markerCreated': 'Character created',
  'history.markerMigrated': 'Sheet migrated',
  'history.added': 'Added',
  'history.removed': 'Removed',
  'history.changed': 'Changed',
  'history.before': 'Before',
  'history.after': 'After',
  'history.arrayAdded': 'Added values',
  'history.arrayRemoved': 'Removed values',
  'history.truncatedValue': 'truncated',
  'history.valuesCount': 'values',
  'history.revisionsCount': 'revisions',
} satisfies Record<string, string>;
