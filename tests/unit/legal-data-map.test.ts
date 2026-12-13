import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  LEGAL_DATA_CATEGORIES,
  LEGAL_RECIPIENTS,
  LEGAL_RETENTION,
  LEGAL_VERSION_RULES,
  type LegalMarkers,
} from '@/lib/legal/data-map';
import { buildPrivacyPolicy, PRIVACY_VERSION } from '@/lib/legal/privacy';
import { buildTerms, TERMS_VERSION } from '@/lib/legal/terms';

/**
 * ─── LANDMARK: LEGAL TEXT = CODE ──────────────────────────────────────────
 * Политика и условия описывают только то, что код действительно обрабатывает:
 * карта данных (`legal/data-map.ts`) перечисляет категории, получателей и
 * сроки, а этот тест проверяет их маркеры в RU/EN текстах обеих документов.
 *
 * Версии не «зеленеют» подгонкой: `PRIVACY_VERSION`/`TERMS_VERSION` обязаны
 * совпадать с картой, а хэш полного текста — с записью текущей версии. Правка
 * текста без смены версии и смена версии без правки одинаково падают.
 */

const BASE_CTX = {
  operatorName: '',
  postalAddress: '',
  contactEmail: 'operator@example.org',
  registryNumber: '',
  hostingProvider: '',
  hostingCountry: 'RU',
  ageMinimum: 16,
  mailEnabled: false,
};

const MAIL_CTX = { ...BASE_CTX, mailEnabled: true };
const DOCS = {
  privacyRu: buildPrivacyPolicy('ru', MAIL_CTX),
  privacyEn: buildPrivacyPolicy('en', MAIL_CTX),
  privacyRuNoMail: buildPrivacyPolicy('ru', BASE_CTX),
  privacyEnNoMail: buildPrivacyPolicy('en', BASE_CTX),
  termsRu: buildTerms('ru', BASE_CTX),
  termsEn: buildTerms('en', BASE_CTX),
};

const normalize = (text: string) => text.toLowerCase().replace(/\s+/gu, ' ');

function assertMarkers(text: string, markers: LegalMarkers, label: string) {
  for (const locale of ['ru', 'en'] as const) {
    for (const marker of markers[locale]) {
      expect(
        normalize(text),
        `${label}: маркер «${marker}» не найден в тексте (${locale})`,
      ).toContain(normalize(marker));
    }
  }
}

function textHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('legal: карта данных ↔ политика', () => {
  it('каждая категория названа в политике RU/EN', () => {
    for (const category of LEGAL_DATA_CATEGORIES) {
      const ru = category.mailOnly ? DOCS.privacyRu : DOCS.privacyRuNoMail;
      const en = category.mailOnly ? DOCS.privacyEn : DOCS.privacyEnNoMail;
      for (const marker of category.policy.ru) {
        expect(normalize(ru), `${category.id}: ${marker}`).toContain(
          normalize(marker),
        );
      }
      for (const marker of category.policy.en) {
        expect(normalize(en), `${category.id}: ${marker}`).toContain(
          normalize(marker),
        );
      }
    }
  });

  it('опционные категории не появляются в политике без своего флага', () => {
    const mail = LEGAL_DATA_CATEGORIES.find((category) => category.mailOnly);
    expect(mail, 'в карте нет ни одной mailOnly-категории').toBeDefined();
    for (const marker of mail!.policy.ru) {
      expect(normalize(DOCS.privacyRuNoMail)).not.toContain(normalize(marker));
    }
  });

  it('получатели и сроки названы в политике RU/EN', () => {
    for (const recipient of LEGAL_RECIPIENTS) {
      assertMarkers(
        DOCS.privacyRu,
        { ru: recipient.policy.ru, en: [] },
        recipient.id,
      );
      for (const marker of recipient.policy.en) {
        expect(normalize(DOCS.privacyEn)).toContain(normalize(marker));
      }
    }
    for (const retention of LEGAL_RETENTION) {
      for (const marker of retention.policy.ru) {
        expect(normalize(DOCS.privacyRu), retention.id).toContain(
          normalize(marker),
        );
      }
      for (const marker of retention.policy.en) {
        expect(normalize(DOCS.privacyEn), retention.id).toContain(
          normalize(marker),
        );
      }
    }
  });
});

describe('legal: карта данных ↔ условия', () => {
  it('категории, которые условия регулируют, названы в RU/EN', () => {
    const regulated = LEGAL_DATA_CATEGORIES.filter(
      (category) => category.terms,
    );
    expect(regulated.length).toBeGreaterThan(0);
    for (const category of regulated) {
      assertMarkers(
        DOCS.termsRu,
        { ru: category.terms!.ru, en: [] },
        category.id,
      );
      for (const marker of category.terms!.en) {
        expect(normalize(DOCS.termsEn)).toContain(normalize(marker));
      }
    }
  });

  it('каждая категория без terms-маркеров объясняет причину', () => {
    for (const category of LEGAL_DATA_CATEGORIES) {
      if (category.terms) continue;
      expect(category.termsNote?.trim(), category.id).toBeTruthy();
    }
  });

  it('получатели названы и в условиях', () => {
    for (const recipient of LEGAL_RECIPIENTS) {
      if (!recipient.terms) continue;
      for (const marker of recipient.terms.ru) {
        expect(normalize(DOCS.termsRu), recipient.id).toContain(
          normalize(marker),
        );
      }
      for (const marker of recipient.terms.en) {
        expect(normalize(DOCS.termsEn), recipient.id).toContain(
          normalize(marker),
        );
      }
    }
  });
});

describe('legal: версии и «текст = код»', () => {
  it('версии совпадают с картой', () => {
    expect(PRIVACY_VERSION).toBe(LEGAL_VERSION_RULES.privacy.current);
    expect(TERMS_VERSION).toBe(LEGAL_VERSION_RULES.terms.current);
  });

  it('хэш текста совпадает с историей текущей версии', () => {
    const privacyHash = textHash(
      [
        DOCS.privacyRuNoMail,
        DOCS.privacyRu,
        DOCS.privacyEnNoMail,
        DOCS.privacyEn,
      ].join('\n\u0000\n'),
    );
    const termsHash = textHash([DOCS.termsRu, DOCS.termsEn].join('\n\u0000\n'));

    const privacy = LEGAL_VERSION_RULES.privacy.history.find(
      (entry) => entry.version === PRIVACY_VERSION,
    );
    const terms = LEGAL_VERSION_RULES.terms.history.find(
      (entry) => entry.version === TERMS_VERSION,
    );
    expect(
      privacy?.hash,
      'нет записи истории для текущей версии политики',
    ).toBe(privacyHash);
    expect(terms?.hash, 'нет записи истории для текущей версии условий').toBe(
      termsHash,
    );
  });

  it('версия без правки текста невозможна: хэши истории уникальны', () => {
    for (const rule of [
      LEGAL_VERSION_RULES.privacy,
      LEGAL_VERSION_RULES.terms,
    ]) {
      const hashes = rule.history.map((entry) => entry.hash);
      expect(new Set(hashes).size, 'одинаковый хэш у двух версий').toBe(
        hashes.length,
      );
      expect(rule.history.at(-1)?.version).toBe(rule.current);
    }
  });
});
