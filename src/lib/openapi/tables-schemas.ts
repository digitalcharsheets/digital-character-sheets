import { ref } from './helpers';

/** Домен tables: schemas; собран из монолита без изменения контракта. */
export const tablesSchemas = {
  PartyDefaultGrant: {
    type: 'object',
    required: ['mode', 'permissions'],
    properties: {
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      permissions: ref('SharePermissions'),
    },
    additionalProperties: false,
  },
  PartySettings: {
    type: 'object',
    required: [
      'playersSeeRoster',
      'playersSeeOtherCharacters',
      'playersSeeHandouts',
      'playersSeeJournal',
      'defaultGrant',
    ],
    properties: {
      playersSeeRoster: { type: 'boolean' },
      playersSeeOtherCharacters: { type: 'boolean' },
      playersSeeHandouts: { type: 'boolean' },
      playersSeeJournal: { type: 'boolean' },
      defaultGrant: ref('PartyDefaultGrant'),
    },
    additionalProperties: false,
  },
  PartyNamedInvite: {
    type: 'object',
    required: [
      'id',
      'label',
      'status',
      'createdAt',
      'expiresAt',
      'maxUses',
      'uses',
    ],
    properties: {
      id: { type: 'string' },
      label: { type: 'string' },
      status: {
        type: 'string',
        enum: ['pending', 'accepted', 'expired', 'revoked'],
      },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: 'string', format: 'date-time' },
      maxUses: { type: 'integer' },
      uses: { type: 'integer' },
      acceptedAt: { type: 'string', format: 'date-time' },
      revokedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  PartyNamedInviteList: {
    type: 'object',
    required: ['success', 'invites', 'limit'],
    properties: {
      success: { type: 'boolean' },
      invites: {
        type: 'array',
        items: ref('PartyNamedInvite'),
      },
      limit: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyNamedInviteRequest: {
    type: 'object',
    required: ['label'],
    properties: {
      label: { type: 'string', minLength: 1, maxLength: 40 },
      days: { type: 'integer', minimum: 1, maximum: 30 },
      maxUses: { type: 'integer', minimum: 1, maximum: 50 },
    },
    additionalProperties: false,
  },
  PartyNamedInviteCreated: {
    type: 'object',
    required: ['success', 'code', 'invite'],
    properties: {
      success: { type: 'boolean' },
      code: { type: 'string' },
      invite: ref('PartyNamedInvite'),
    },
    additionalProperties: false,
  },
  PartyView: {
    type: 'object',
    required: [
      'id',
      'name',
      'description',
      'systemId',
      'role',
      'createdAt',
      'updatedAt',
      'rev',
      'grantsRev',
      'archivedAt',
      'memberCount',
      'grantCount',
      'activeGrantCount',
      'lastSessionAt',
      'settings',
    ],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      description: { type: 'string' },
      systemId: { type: 'string' },
      role: { type: 'string', enum: ['gm', 'player'] },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      rev: { type: 'integer' },
      grantsRev: { type: 'integer' },
      archivedAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
      },
      memberCount: {
        type: 'integer',
        description:
          'Members the caller can see: everyone for the GM; for a player everyone only with `playersSeeRoster`, otherwise just themselves.',
      },
      grantCount: {
        type: 'integer',
        description:
          'Sheets the caller can see: all for the GM; a player gets their own grants, visible NPCs and, with both roster settings on, other players’ cards.',
      },
      activeGrantCount: {
        type: 'integer',
        description:
          'The same visible set as `grantCount`, counting grants the server marks active. The marker is internal (one active PC grant per member) and the UI does not show it.',
      },
      lastSessionAt: {
        type: 'string',
        format: 'date',
        nullable: true,
        description:
          'Date of the latest journal session (`YYYY-MM-DD`), or null when the journal is empty.',
      },
      settings: ref('PartySettings'),
    },
    additionalProperties: false,
  },
  PartyMemberView: {
    type: 'object',
    required: ['id', 'displayName', 'color', 'role', 'joinedAt', 'self'],
    properties: {
      id: { type: 'string' },
      displayName: { type: 'string' },
      color: {
        type: 'string',
        pattern: '^#[0-9A-F]{6}$',
        description:
          'Avatar colour derived from the member login on the server, so profile, members, TV card and PC token match.',
      },
      role: { type: 'string', enum: ['gm', 'player'] },
      joinedAt: { type: 'string', format: 'date-time' },
      self: {
        type: 'boolean',
        description:
          'True when this member is the caller; lets the UI offer "My character" without exposing uid.',
      },
    },
    additionalProperties: false,
  },
  PartyGrantView: {
    type: 'object',
    required: [
      'id',
      'memberId',
      'characterId',
      'mode',
      'permissions',
      'kind',
      'active',
      'visibleToPlayers',
      'updatedAt',
    ],
    properties: {
      id: { type: 'string' },
      memberId: { type: 'string' },
      characterId: { type: 'string' },
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      permissions: ref('SharePermissions'),
      kind: { type: 'string', enum: ['pc', 'npc'] },
      active: { type: 'boolean' },
      visibleToPlayers: { type: 'boolean' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  PartyListResponse: {
    type: 'object',
    required: ['success', 'parties'],
    properties: {
      success: { type: 'boolean' },
      parties: { type: 'array', items: ref('PartyView') },
    },
    additionalProperties: false,
  },
  PartyDetailView: {
    type: 'object',
    required: ['success', 'party', 'members', 'grants'],
    properties: {
      success: { type: 'boolean' },
      party: ref('PartyView'),
      members: { type: 'array', items: ref('PartyMemberView') },
      grants: { type: 'array', items: ref('PartyGrantView') },
    },
    additionalProperties: false,
  },
  PartyCreateRequest: {
    type: 'object',
    required: ['name', 'systemId'],
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      description: { type: 'string', maxLength: 500 },
      systemId: {
        type: 'string',
        description: 'Registered game edition; immutable after creation.',
      },
      settings: ref('PartySettings'),
    },
    additionalProperties: false,
  },
  PartyInviteView: {
    type: 'object',
    required: ['code', 'expiresAt', 'maxUses'],
    properties: {
      code: { type: 'string' },
      expiresAt: { type: 'string', format: 'date-time' },
      maxUses: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyCreateResponse: {
    type: 'object',
    required: ['success', 'party', 'invite'],
    properties: {
      success: { type: 'boolean' },
      party: ref('PartyView'),
      invite: {
        oneOf: [ref('PartyInviteView'), { type: 'null' }],
        description: 'Shown once; the file stores only the HMAC.',
      },
    },
    additionalProperties: false,
  },
  PartyResponse: {
    type: 'object',
    required: ['success', 'party'],
    properties: {
      success: { type: 'boolean' },
      party: ref('PartyView'),
    },
    additionalProperties: false,
  },
  PartyDeleteResponse: {
    type: 'object',
    required: ['success', 'deletedAt', 'restoreDays'],
    properties: {
      success: { type: 'boolean' },
      deletedAt: { type: 'string', format: 'date-time' },
      restoreDays: {
        type: 'integer',
        description:
          'Days the operator can restore the party from `.trash/parties`.',
      },
    },
    additionalProperties: false,
  },
  PartyTrashEntry: {
    type: 'object',
    required: [
      'partyId',
      'name',
      'deletedAt',
      'expiresAt',
      'systemId',
      'memberCount',
      'grantCount',
    ],
    properties: {
      partyId: { type: 'string' },
      name: { type: 'string' },
      deletedAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: 'string', format: 'date-time' },
      systemId: {
        type: 'string',
        nullable: true,
        description: 'Edition of the trashed party, for the reused PartyCard.',
      },
      memberCount: {
        type: 'integer',
        description: 'Members in the trashed party.json; zero if unreadable.',
      },
      grantCount: {
        type: 'integer',
        description: 'Grants in the trashed party.json; zero if unreadable.',
      },
    },
    additionalProperties: false,
  },
  PartyTrashListResponse: {
    type: 'object',
    required: ['success', 'parties', 'retentionDays'],
    properties: {
      success: { type: 'boolean' },
      parties: { type: 'array', items: ref('PartyTrashEntry') },
      retentionDays: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyTrashRestoreResponse: {
    type: 'object',
    required: ['success', 'party'],
    properties: {
      success: { type: 'boolean' },
      party: ref('PartyTrashEntry'),
    },
    additionalProperties: false,
  },
  PartyPatchRequest: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 80 },
      description: { type: 'string', maxLength: 500 },
      settings: ref('PartySettings'),
      systemId: {
        type: 'string',
        description:
          'Accepted only when it equals the current edition; any other value is `400 system_immutable`.',
      },
    },
    additionalProperties: false,
  },
  PartyInviteRequest: {
    type: 'object',
    properties: {
      days: { type: 'integer', minimum: 1, maximum: 30 },
      maxUses: { type: 'integer', minimum: 1, maximum: 50 },
    },
    additionalProperties: false,
  },
  PartyInviteResponse: {
    type: 'object',
    required: ['success', 'code', 'expiresAt', 'maxUses'],
    properties: {
      success: { type: 'boolean' },
      code: { type: 'string' },
      expiresAt: { type: 'string', format: 'date-time' },
      maxUses: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyInviteStatus: {
    type: 'object',
    required: ['success', 'active'],
    properties: {
      success: { type: 'boolean' },
      active: { type: 'boolean' },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: 'string', format: 'date-time' },
      uses: { type: 'integer' },
      maxUses: { type: 'integer' },
      displayable: {
        type: 'boolean',
        description:
          'The stored hash matches the code derived from the party id and issue moment; `false` means the code cannot be shown and must be reissued.',
      },
      code: {
        type: 'string',
        description:
          'The derived common invite code; present only when `displayable` is true.',
      },
    },
    additionalProperties: false,
  },
  PartyGrantsInput: {
    type: 'object',
    required: ['characterId'],
    properties: {
      characterId: { type: 'string' },
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      permissions: ref('SharePermissions'),
    },
    additionalProperties: false,
  },
  PartyNpcInput: {
    type: 'object',
    required: ['characterId'],
    properties: {
      characterId: { type: 'string' },
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      permissions: ref('SharePermissions'),
      visibleToPlayers: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  PartyNpcsRequest: {
    type: 'object',
    required: ['npcs'],
    properties: {
      npcs: { type: 'array', items: ref('PartyNpcInput') },
    },
    additionalProperties: false,
  },
  PartyGrantsRequest: {
    type: 'object',
    required: ['grants'],
    properties: {
      grants: { type: 'array', items: ref('PartyGrantsInput') },
    },
    additionalProperties: false,
  },
  PartyGrantsResponse: {
    type: 'object',
    required: ['success', 'grantsRev', 'grants'],
    properties: {
      success: { type: 'boolean' },
      grantsRev: { type: 'integer' },
      grants: { type: 'array', items: ref('PartyGrantView') },
    },
    additionalProperties: false,
  },
  RosterEntryView: {
    type: 'object',
    required: [
      'memberId',
      'memberColor',
      'memberName',
      'characterId',
      'characterName',
      'systemId',
      'mode',
      'kind',
      'active',
      'available',
      'updatedAt',
    ],
    properties: {
      memberId: { type: 'string' },
      memberColor: {
        type: 'string',
        pattern: '^#[0-9A-F]{6}$',
        description: 'Member avatar colour for PC tokens in the editor.',
      },
      memberName: { type: 'string' },
      characterId: { type: 'string' },
      characterName: { type: 'string', nullable: true },
      systemId: { type: 'string' },
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      kind: { type: 'string', enum: ['pc', 'npc'] },
      active: { type: 'boolean' },
      available: { type: 'boolean' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: false,
  },
  PartyRosterResponse: {
    type: 'object',
    required: ['success', 'members', 'characters'],
    properties: {
      success: { type: 'boolean' },
      members: { type: 'array', items: ref('PartyMemberView') },
      characters: { type: 'array', items: ref('RosterEntryView') },
    },
    additionalProperties: false,
  },
  PartyCharacterResponse: {
    type: 'object',
    required: ['success', 'character', 'mode', 'permissions'],
    properties: {
      success: { type: 'boolean' },
      character: ref('Character'),
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      permissions: ref('SharePermissions'),
    },
    additionalProperties: false,
  },
  PartyNoteDoc: {
    type: 'object',
    required: ['id', 'title', 'body', 'kind', 'createdAt', 'updatedAt', 'rev'],
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      body: { type: 'string' },
      kind: { type: 'string', enum: ['note', 'handout'] },
      tag: {
        type: 'string',
        enum: ['prep', 'npc', 'location', 'secret', 'other'],
      },
      visibility: {
        oneOf: [
          { type: 'string', enum: ['all'] },
          { type: 'array', items: { type: 'string' } },
        ],
        description: 'Present on shared documents only; member ids or `all`.',
      },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      rev: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyNoteListResponse: {
    type: 'object',
    required: ['success', 'docs'],
    properties: {
      success: { type: 'boolean' },
      docs: { type: 'array', items: ref('PartyNoteDoc') },
    },
    additionalProperties: false,
  },
  PartyNoteResponse: {
    type: 'object',
    required: ['success', 'doc'],
    properties: {
      success: { type: 'boolean' },
      doc: ref('PartyNoteDoc'),
    },
    additionalProperties: false,
  },
  PartyNoteCreateRequest: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 120 },
      body: { type: 'string', maxLength: 50000 },
      tag: {
        type: 'string',
        enum: ['prep', 'npc', 'location', 'secret', 'other'],
      },
    },
    additionalProperties: false,
  },
  PartySharedCreateRequest: {
    type: 'object',
    required: ['title', 'kind', 'visibility'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 120 },
      body: { type: 'string', maxLength: 50000 },
      kind: { type: 'string', enum: ['note', 'handout'] },
      visibility: {
        oneOf: [
          { type: 'string', enum: ['all'] },
          { type: 'array', items: { type: 'string' }, minItems: 1 },
        ],
      },
      tag: {
        type: 'string',
        enum: ['prep', 'npc', 'location', 'secret', 'other'],
      },
    },
    additionalProperties: false,
  },
  PartySessionView: {
    type: 'object',
    required: [
      'id',
      'title',
      'date',
      'recap',
      'attendance',
      'updatedAt',
      'rev',
    ],
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      date: { type: 'string', format: 'date' },
      recap: { type: 'string' },
      gmNotes: {
        type: 'string',
        description: 'GM payload only; absent from the player response.',
      },
      attendance: { type: 'array', items: { type: 'string' } },
      xp: { type: 'integer', minimum: 0 },
      loot: { type: 'string' },
      updatedAt: { type: 'string', format: 'date-time' },
      rev: { type: 'integer' },
    },
    additionalProperties: false,
  },
  PartyJournalResponse: {
    type: 'object',
    required: ['success', 'sessions'],
    properties: {
      success: { type: 'boolean' },
      sessions: { type: 'array', items: ref('PartySessionView') },
    },
    additionalProperties: false,
  },
  PartySessionResponse: {
    type: 'object',
    required: ['success', 'session'],
    properties: {
      success: { type: 'boolean' },
      session: ref('PartySessionView'),
    },
    additionalProperties: false,
  },
  PartySessionCreateRequest: {
    type: 'object',
    required: ['title', 'date'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 120 },
      date: { type: 'string', format: 'date' },
      recap: { type: 'string', maxLength: 50000 },
      gmNotes: { type: 'string', maxLength: 50000 },
      attendance: { type: 'array', items: { type: 'string' } },
      xp: { type: 'integer', minimum: 0 },
      loot: { type: 'string', maxLength: 50000 },
    },
    additionalProperties: false,
  },
  MemberDisplayLinkView: {
    type: 'object',
    required: ['active'],
    description:
      'Display link as seen by a party member: the players’ Scenes tab uses it to open the shared screen while the GM keeps the link active.',
    properties: {
      active: { type: 'boolean' },
      displayable: { type: 'boolean' },
      path: {
        type: 'string',
        description: '`/display/<token>` when derivable.',
      },
      expiresAt: {
        oneOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }],
      },
    },
    additionalProperties: false,
  },
  MemberDisplayLinkResponse: {
    type: 'object',
    required: ['success', 'display'],
    properties: {
      success: { type: 'boolean' },
      display: ref('MemberDisplayLinkView'),
    },
    additionalProperties: false,
  },
  PartyJoinRequest: {
    type: 'object',
    required: ['code'],
    properties: {
      code: {
        type: 'string',
        minLength: 8,
        maxLength: 12,
        description:
          'Invite code (8 Crockford base32 characters). Case, dashes, spaces and O/I/L substitutions are normalized; the code is never put in the URL.',
      },
    },
    additionalProperties: false,
  },
  PartyJoinResponse: {
    type: 'object',
    required: ['success', 'partyId', 'alreadyMember'],
    properties: {
      success: { type: 'boolean' },
      partyId: {
        type: 'string',
        description: 'Party id (`p_` and Crockford base32).',
      },
      alreadyMember: {
        type: 'boolean',
        description:
          'True when the caller was already a member; uses is not incremented.',
      },
    },
    additionalProperties: false,
  },
};
