import { request, type APIRequestContext } from '@playwright/test';

import type { DemoAccount } from './state';

/**
 * ─── LANDMARK: DEMO PARTY SEED ────────────────────────────────────────────
 * Вступление P2/P3 и подключение их листов через публичный API. Ключевой
 * игрок P1 и его лист остаются в кадре, а фоновая партия собирается здесь,
 * чтобы клип про состав не превращался в пересказ трёх одинаковых форм.
 */

interface PartyDetail {
  party: {
    id: string;
    grantsRev: number;
    memberCount?: number;
  };
  members: Array<{
    id: string;
    self?: boolean;
    displayName: string;
    role: 'gm' | 'player';
  }>;
}

async function readPartyDetail(
  api: APIRequestContext,
  baseURL: string,
  tableId: string,
): Promise<PartyDetail> {
  const response = await api.get(`${baseURL}/api/parties/${tableId}`);
  if (!response.ok()) {
    throw new Error(
      `Не удалось прочитать стол ${tableId}: HTTP ${response.status()}`,
    );
  }
  return (await response.json()) as PartyDetail;
}

export async function selfMemberId(
  api: APIRequestContext,
  baseURL: string,
  tableId: string,
): Promise<string> {
  const detail = await readPartyDetail(api, baseURL, tableId);
  const self = detail.members.find((member) => member.self);
  if (!self) {
    throw new Error(`В составе стола ${tableId} нет собственного участника`);
  }
  return self.id;
}

export async function joinPlayerWithSheet(options: {
  baseURL: string;
  account: DemoAccount;
  tableId: string;
  code: string;
  characterId: string;
}): Promise<{ memberId: string }> {
  const { baseURL, account, tableId, code, characterId } = options;
  const api = await request.newContext({ baseURL });

  try {
    const login = await api.post(`${baseURL}/api/auth`, {
      data: { username: account.username, password: account.password },
    });
    if (!login.ok()) {
      throw new Error(
        `Не удалось войти ${account.username}: HTTP ${login.status()}`,
      );
    }

    const join = await api.post(`${baseURL}/api/parties/join`, {
      data: { code },
    });
    if (!join.ok()) {
      throw new Error(
        `Не удалось вступить в стол ${tableId} (${account.username}): HTTP ${join.status()}`,
      );
    }

    const detail = await readPartyDetail(api, baseURL, tableId);
    const memberId = await selfMemberId(api, baseURL, tableId);
    const grants = await api.put(`${baseURL}/api/parties/${tableId}/grants`, {
      headers: { 'If-Match': `"${detail.party.grantsRev}"` },
      data: { grants: [{ characterId }] },
    });
    if (!grants.ok()) {
      throw new Error(
        `Не удалось подключить лист ${characterId} к столу ${tableId}: HTTP ${grants.status()}`,
      );
    }
    return { memberId };
  } finally {
    await api.dispose();
  }
}
