/** EN-словарь домена «shell»: ключи/значения перенесены из монолита без изменений. */
export const enShell = {
  'about.title': 'About this project',
  'about.subtitle':
    'Self-hosted character sheets for tabletop RPGs: one server, JSON files, no third-party tracking.',
  'about.whatTitle': 'What it is',
  'about.whatBody':
    'Digital Character Sheets keeps characters for several tabletop systems in one place: create a sheet, edit it in place, track history, share a read-only link. It runs on your own server, and every sheet is a JSON file in the data directory.',
  'about.stackTitle': 'Stack',
  'about.stackBody':
    'Next.js (App Router) and React with Tailwind CSS. Games are plugins with a manifest: the core knows no rules, it renders sheets and navigation through the plugin registry. Storage is the file system, without a database.',
  'about.privacyTitle': 'Your data',
  'about.privacyBody':
    'Accounts, sheets, history and sessions live in the data directory of this server: no database, no third-party services, no analytics or trackers. A share link is read-only and can be revoked at any time. What exactly is stored, why, on what basis and for how long is described in the privacy policy.',
  'about.privacyBodyPrivate':
    'Accounts, sheets, history and sessions live in the data directory of this server: no database, no third-party services, no analytics or trackers. A share link is read-only and can be revoked at any time. This is a private instance: the operator is responsible for the data and for how it is stored and used.',
  'about.creditsTitle': 'Credits',
  'about.creditsBody':
    'Idea and project — OtherSelf; code and infrastructure — Ruslan Komlev (ThFree). The sources are MIT-licensed; no third-party text or artwork ships with them.',
  'about.disclaimerTitle': 'Disclaimer',
  'about.disclaimerBody':
    'The project is unofficial and is not affiliated with the publishers of the game systems. Rules text and trademarks belong to their owners. The build ships no rulebook text: labels, numbers and short mechanical statements; example phrases are invented for the demo, and your own text stays in your sheet.',
  'about.linksTitle': 'Links',
  'about.docs': 'Documentation',
  'about.api': 'API reference',
  'docs.title': 'Documentation',
  'docs.search': 'Search',
  'docs.openSearch': 'Open search',
  'docs.backToTop': 'Back to top',
  'docs.closeSearch': 'Close search',
  'docs.onThisPage': 'On this page',
  'docs.noHeadings': 'No headings',
  'docs.tableOfContents': 'Table of contents',
  'docs.previousPage': 'Previous page',
  'docs.nextPage': 'Next page',
  'docs.openSidebar': 'Open sidebar',
  'docs.closeSidebar': 'Close sidebar',
  'docs.noResults': 'No results found',
  'docs.searchFailed': 'Search failed',
  'docs.skipToContent': 'Skip to content',
  'maintenance.title': 'Down for maintenance',
  'maintenance.body':
    'The server is being updated. Check back in a few minutes — data and accounts are safe.',
  'maintenance.checkStatus': 'Check status',
  'maintenance.checking': 'Checking…',
  'maintenance.stillDown':
    'Still under maintenance — the site will come back on its own.',
  'maintenance.unavailable': 'Could not check the status. Is the service down?',
  'maintenance.contact': 'If this takes long, write to the operator.',
  'privateInstance.title': 'Private instance',
  'privateInstance.notice':
    'This instance is for a trusted local network. The privacy policy and terms pages are disabled; the operator is responsible for the data. Do not expose it to the internet.',
  // Страница подключения /connect: QR на LAN-адрес, шаги и предупреждение.
  'connect.eyebrow': 'Local network',
  'connect.title': 'Connect from your phone',
  'connect.subtitle': 'Join {name} from a phone or tablet on the same Wi-Fi.',
  'connect.metaTitle': 'Connect to this server',
  'connect.metaDescription':
    'Scan the QR code or open the local network address on your phone to join this instance.',
  'connect.warningTitle': 'Trusted network only',
  'connect.warningBody':
    'The connection is unencrypted HTTP. Do not expose this server to the internet or use it on public Wi-Fi.',
  'connect.addressLabel': 'Address for your phone',
  'connect.qrAlt': 'QR code for {url}',
  'connect.otherAddresses': 'Other addresses',
  'connect.linkLocalHint':
    'A 169.254.x.x address is a fallback and may not work from a phone. If the phone cannot open it, connect this computer to Wi-Fi or Ethernet.',
  'connect.addressHint':
    'If your phone cannot open this address, check the network settings on this computer.',
  'connect.stepsTitle': 'How to connect',
  'connect.step1Title': 'Join the same Wi-Fi',
  'connect.step1Body':
    'The phone and this computer must be on the same local network.',
  'connect.step2Title': 'Scan the QR code or open the link',
  'connect.step2Body':
    'Point the camera at the code, or type the address into the browser.',
  'connect.step3Title': 'Sign in or create an account',
  'connect.step3Body':
    'Register on the sign-in page; a game master can also send an invite link.',
  'connect.emptyTitle': 'No local network address found',
  'connect.emptyBody':
    'Connect this computer to Wi-Fi or Ethernet, then reload the page. On this computer the app is available at:',
  'connect.emptyHint':
    'If the network is non-standard, the server operator can set the address via DCS_CONNECT_URL.',
  'connect.openApp': 'Open the app',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
  'footer.label': 'Site footer',
  'footer.repository': 'Source code',
  'footer.license': 'MIT license',
  'footer.about': 'About',
  'error.statusLabel': 'HTTP status',
  'error.400.title': 'Bad request',
  'error.400.description':
    'The server could not understand the request. Check the address or the data you sent, then try again.',
  'error.401.title': 'Sign-in required',
  'error.401.description':
    'Your session is missing or has expired. Sign in to continue where you left off.',
  'error.403.title': 'Access denied',
  'error.403.description':
    'This account does not have permission to open this page. If you expected access, sign in with another account or ask an administrator.',
  'error.404.title': 'Page not found',
  'error.404.description':
    'The page may have been moved or deleted, or the link is outdated. Check the address and return to the dashboard.',
  'error.409.title': 'Conflict',
  'error.409.description':
    'The data changed while you were working with it. Reload the page, check the latest version and repeat the action.',
  'error.413.title': 'Request too large',
  'error.413.description':
    'The data you tried to send is larger than the server accepts. Reduce the file or the text and try again.',
  'error.429.title': 'Too many requests',
  'error.429.description':
    'Too many attempts came from this address. Wait a few minutes and reload the page.',
  'error.500.title': 'Internal server error',
  'error.500.description':
    'The server could not complete the request. Your data is intact: try again or reload the page.',
  'error.503.title': 'Service unavailable',
  'error.503.description':
    'The server is updating or temporarily unavailable. Reload the page in a moment; unsaved changes in an open sheet are not affected.',
  'demo.heroTitle': 'Try Before You Commit',
  'demo.heroSubtitle':
    "Explore digital character sheets for supported tabletop systems. Create a new character or preview a pre-made sheet. When you're ready to save your progress, simply create an account!",
  'demo.createCardTitle': 'Create Your Own Character',
  'demo.createCardDesc':
    'Start building your hero from scratch. Your progress is saved in this browser, and you can create an account at the end to keep it forever.',
  'demo.createCardAction': 'Start Character Creation',
  'demo.exploreCardTitle': 'Explore Pre-made Sheets',
  'demo.exploreCardDesc':
    'Interact with a fully populated demo character sheet to see how the system works. Create an account to save changes or make your own.',
  'demo.modeActive': 'Demo Mode Active',
  'demo.modeHint':
    'You are viewing a preview of {name}. Changes made here are temporary until you create an account.',
  'demo.createAccountToSave': 'Create Account to Save',
  'demo.eyebrow': 'Live demo',
  'demo.liveTitle': 'Try it live',
  'demo.liveLead':
    'Pick an edition to open a live sheet, or start a new character from scratch.',
  'demo.moreTitle': 'More than character sheets',
  'demo.moreLead':
    'Tables, scenes, a shared TV screen and read-only links are part of the same campaign.',
  'demo.saveTitle': 'Keep your sheets',
  'narrative.empty': 'Nothing here yet. Use Edit to write it.',
  'narrative.preview': 'Preview',
  'boot.title': 'Opening your sheets',
  'boot.titleTables': 'Opening your tables',
  'boot.stepInterface': 'Loading the interface',
  'boot.stepSession': 'Checking your session',
  'boot.stepSheets': 'Reading your sheets',
  'boot.stepTables': 'Reading your tables',
  'boot.statusDone': 'done',
  'boot.progressLabel': 'Loading progress',
  'boot.hint': 'Usually takes less than a second',
  'boot.activityFiles': 'downloaded {size} · {count} files',
  'boot.activityKb': '{kb} KB',
  'boot.activityMb': '{mb} MB',
  'boot.activityReady': 'almost ready',
  'boot.hintSlow': 'Taking longer than usual — still working',
  'boot.stallClosedTitle': 'The page is taking a long time',
  'boot.stallClosedBody':
    'The app may be updating, or the connection is slow. Wait a little or reload the page.',
  'boot.stallNetworkTitle': 'Slow connection',
  'boot.stallNetworkBody':
    'Still loading: on a slow connection this can take up to a minute.',
  'boot.stallServerTitle': 'The server is not responding',
  'boot.stallServerBody':
    'The data has not arrived yet. You can wait or reload the page.',
  'boot.reload': 'Reload page',
  'boot.wait': 'Wait',
} satisfies Record<string, string>;
