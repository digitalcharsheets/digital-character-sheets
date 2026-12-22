'use client';

import * as React from 'react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { AccordionSectionHeader, MicroTitle } from '../kit';
import sheetGrids from './sheet-grids.module.css';

const RACE_TRANSLATION_KEYS: Record<string, string> = {
  Aarakocra: 'dnd.raceAarakocra',
  Aasimar: 'dnd.raceAasimar',
  Autognome: 'dnd.raceAutognome',
  'Astral elf': 'dnd.raceAstralelf',
  Bugbear: 'dnd.raceBugbear',
  Vedalken: 'dnd.raceVedalken',
  Verdan: 'dnd.raceVerdan',
  'Simic hybrid': 'dnd.raceSimichybrid',
  Gith: 'dnd.raceGith',
  Giff: 'dnd.raceGiff',
  Gnome: 'dnd.raceGnome',
  Goblin: 'dnd.raceGoblin',
  Goliath: 'dnd.raceGoliath',
  Grung: 'dnd.raceGrung',
  Dwarf: 'dnd.raceDwarf',
  Genasi: 'dnd.raceGenasi',
  Dragonborn: 'dnd.raceDragonborn',
  Harengon: 'dnd.raceHarengon',
  Kalashtar: 'dnd.raceKalashtar',
  Kender: 'dnd.raceKender',
  Kenku: 'dnd.raceKenku',
  Centaur: 'dnd.raceCentaur',
  Kobold: 'dnd.raceKobold',
  Warforged: 'dnd.raceWarforged',
  Leonin: 'dnd.raceLeonin',
  Locathah: 'dnd.raceLocathah',
  Loxodon: 'dnd.raceLoxodon',
  Lizardfolk: 'dnd.raceLizardfolk',
  Minotaur: 'dnd.raceMinotaur',
  Orc: 'dnd.raceOrc',
  Plasmoid: 'dnd.racePlasmoid',
  'Half-orc': 'dnd.raceHalforc',
  Halfling: 'dnd.raceHalfling',
  'Half-elf': 'dnd.raceHalfelf',
  Satyr: 'dnd.raceSatyr',
  Owlin: 'dnd.raceOwlin',
  Tabaxi: 'dnd.raceTabaxi',
  Tiefling: 'dnd.raceTiefling',
  Tortle: 'dnd.raceTortle',
  'Thri-kreen': 'dnd.raceThrikreen',
  Triton: 'dnd.raceTriton',
  Firbolg: 'dnd.raceFirbolg',
  Fairy: 'dnd.raceFairy',
  Hadozee: 'dnd.raceHadozee',
  Hobgoblin: 'dnd.raceHobgoblin',
  Changeling: 'dnd.raceChangeling',
  Human: 'dnd.raceHuman',
  Shifter: 'dnd.raceShifter',
  Elf: 'dnd.raceElf',
  'Yuan-ti Pureblood': 'dnd.raceYuantPureblood',
};

const BG_TRANSLATION_KEYS: Record<string, string> = {
  Entertainer: 'dnd.bgEntertainer',
  Urchin: 'dnd.bgUrchin',
  Noble: 'dnd.bgNoble',
  'Guild Artisan': 'dnd.bgGuildArtisan',
  Sailor: 'dnd.bgSailor',
  Sage: 'dnd.bgSage',
  'Folk Hero': 'dnd.bgFolkHero',
  Hermit: 'dnd.bgHermit',
  Outlander: 'dnd.bgOutlander',
  Charlatan: 'dnd.bgCharlatan',
  Pirate: 'dnd.bgPirate',
  Criminal: 'dnd.bgCriminal',
  Acolyte: 'dnd.bgAcolyte',
  Soldier: 'dnd.bgSoldier',
  Gambler: 'dnd.bgGambler',
  Plaintiff: 'dnd.bgPlaintiff',
  'Failed Merchant': 'dnd.bgFailedMerchant',
  'Celebrity Adventurers Scion': 'dnd.bgCelebrityAdventurersScion',
  'Rival Intern': 'dnd.bgRivalIntern',
  'Giant Foundling': 'dnd.bgGiantFoundling',
  'Rune Carver': 'dnd.bgRuneCarver',
  Rewarded: 'dnd.bgRewarded',
  Ruined: 'dnd.bgRuined',
  'House Agent': 'dnd.bgHouseAgent',
  'Volstrucker Agent': 'dnd.bgVolstruckerAgent',
  Grinner: 'dnd.bgGrinner',
  'Golgari Agent': 'dnd.bgGolgariAgent',
  'Gruul Anarch': 'dnd.bgGruulAnarch',
  'Izzet Engineer': 'dnd.bgIzzetEngineer',
  'Rakdos Cultist': 'dnd.bgRakdosCultist',
  'Boros Legionnaire': 'dnd.bgBorosLegionnaire',
  'Dimir Operative': 'dnd.bgDimirOperative',
  'Selesnya Initiate': 'dnd.bgSelesnyaInitiate',
  'Orzhov Representative': 'dnd.bgOrzhovRepresentative',
  'Simic Scientist': 'dnd.bgSimicScientist',
  'Azorius Functionary': 'dnd.bgAzoriusFunctionary',
  Athlete: 'dnd.bgAthlete',
  'Planar Philosopher': 'dnd.bgPlanarPhilosopher',
  'Gate Warden': 'dnd.bgGateWarden',
  'Astral Drifter': 'dnd.bgAstralDrifter',
  Wildspacer: 'dnd.bgWildspacer',
  'Mercenary Veteran': 'dnd.bgMercenaryVeteran',
  'Urban Bounty Hunter': 'dnd.bgUrbanBountyHunter',
  'City Watch': 'dnd.bgCityWatch',
  'Far Traveler': 'dnd.bgFarTraveler',
  'Waterdhavian Noble': 'dnd.bgWaterdhavianNoble',
  'Clan Crafter': 'dnd.bgClanCrafter',
  Inheritor: 'dnd.bgInheritor',
  'Faction Agent': 'dnd.bgFactionAgent',
  Courtier: 'dnd.bgCourtier',
  'Knight of the Order': 'dnd.bgKnightoftheOrder',
  'Uthgardt Tribe Member': 'dnd.bgUthgardtTribeMember',
  'Cloistered Scholar': 'dnd.bgCloisteredScholar',
  'Haunted One': 'dnd.bgHauntedOne',
  Investigator: 'dnd.bgInvestigator',
  Faceless: 'dnd.bgFaceless',
  'Mage of Hight Sorcery': 'dnd.bgMageofHightSorcery',
  'Knight of Solamnia': 'dnd.bgKnightofSolamnia',
  Smuggler: 'dnd.bgSmuggler',
  Shipwright: 'dnd.bgShipwright',
  Marine: 'dnd.bgMarine',
  Fisher: 'dnd.bgFisher',
  'Witherbloom Student': 'dnd.bgWitherbloomStudent',
  'Quandrix Student': 'dnd.bgQuandrixStudent',
  'Lorehold Student': 'dnd.bgLoreholdStudent',
  'Prismari Student': 'dnd.bgPrismariStudent',
  'Silverquill Student': 'dnd.bgSilverquillStudent',
  Anthropologist: 'dnd.bgAnthropologist',
  Archeologist: 'dnd.bgArcheologist',
  'Witchlight Hand': 'dnd.bgWitchlightHand',
  Feylost: 'dnd.bgFeylost',
};

const ALIGNMENT_TRANSLATION_KEYS: Record<string, string> = {
  'Lawful Good': 'dnd.alignmentLawfulGood',
  'Neutral Good': 'dnd.alignmentNeutralGood',
  'Chaotic Good': 'dnd.alignmentChaoticGood',
  'Lawful Neutral': 'dnd.alignmentLawfulNeutral',
  Neutral: 'dnd.alignmentTrueNeutral',
  'Chaotic Neutral': 'dnd.alignmentChaoticNeutral',
  'Lawful Evil': 'dnd.alignmentLawfulEvil',
  'Neutral Evil': 'dnd.alignmentNeutralEvil',
  'Chaotic Evil': 'dnd.alignmentChaoticEvil',
};

const DetailField = ({
  label,
  value,
  editing,
  onChange,
}: {
  label: string;
  value: string | number;
  editing: boolean;
  onChange: (val: string) => void;
}) => (
  <div className="flex flex-col gap-1">
    <MicroTitle className="tracking-normal">{label}</MicroTitle>
    {editing ? (
      <Input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 p-1 text-xs max-md:h-10"
      />
    ) : (
      // Имя и другие значения не режем многоточием: в узкой карточке они
      // переносятся на вторую строку, а полное значение есть в подсказке.
      <span
        className="text-sm font-semibold break-words"
        title={String(value || '-')}
      >
        {value || '-'}
      </span>
    )}
  </div>
);

// Dropdown field for select options
const DetailSelectField = ({
  label,
  value,
  editing,
  onChange,
  options,
  translationKeys,
  t,
}: {
  label: string;
  value: string;
  editing: boolean;
  onChange: (val: string) => void;
  options: string[];
  translationKeys: Record<string, string>;
  t: (key: string) => string;
}) => {
  // Значение вне списка приходит из старых/импортированных листов. Без
  // отдельного пункта Radix Select показывал бы пустое поле; добавляем
  // текущее значение первым, чтобы оно не терялось при правке.
  const selectOptions =
    value && !options.includes(value) ? [value, ...options] : options;

  return (
    <div className="flex flex-col gap-1">
      <MicroTitle className="tracking-normal">{label}</MicroTitle>
      {editing ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger aria-label={label} className="h-7 text-xs max-md:h-10">
            <SelectValue placeholder="-" />
          </SelectTrigger>
          <SelectContent className="max-h-[300px]">
            {selectOptions.map((opt) => (
              <SelectItem key={opt} value={opt} className="text-xs">
                {t(translationKeys[opt] || opt)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span
          className="line-clamp-2 text-sm font-semibold"
          title={value ? t(translationKeys[value] || value) : undefined}
        >
          {value ? t(translationKeys[value] || value) : '-'}
        </span>
      )}
    </div>
  );
};

export interface HeaderData {
  background: string;
  race: string;
  alignment: string;
  age: string;
  eyes: string;
  skin: string;
  height: string;
  weight: string;
  hair: string;
  backstory: string;
  notes: string;
}

interface CharacterInfoSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialName: string;
  initialHeaderData: HeaderData;
  /**
   * Маршрут патча для листа компаньона: массив `companions` пишет общий
   * черновик списка, а вложенная секция отдаёт ему только изменённые поля.
   */
  onPersist?: (patch: Partial<HeaderData> & { name?: string }) => void;
}

export function DndCharacterInfoSection({
  characterId,
  initialName,
  initialHeaderData,
  onPersist,
  idPrefix,
}: CharacterInfoSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, shareAccess } = useCharacterContext();
  const { t } = useTranslation();

  const [isOpen, setIsOpen] = React.useState(true);
  /**
   * Снимок полей на момент последнего чистого состояния. Сохраняем только
   * изменённые поля: иначе карточка отправляла и свою старую копию заметок,
   * затирая текст, сохранённый панелью «Заметки» (её правка обновляет
   * `character.notes`, но локальный черновик карточки её не видел).
   */
  const baselineRef = React.useRef({
    name: initialName,
    header: { ...initialHeaderData },
  });
  const source = React.useMemo(
    () => ({ name: initialName, header: initialHeaderData }),
    [initialName, initialHeaderData],
  );
  const { draft, setDraft, dirty } = useSectionDraft({
    source,
    syncKey: characterId,
    save: (value) => {
      const baseline = baselineRef.current;
      const patch: Partial<HeaderData> & { name?: string } = {};
      if (value.name !== baseline.name) patch.name = value.name;
      for (const key of Object.keys(value.header) as (keyof HeaderData)[]) {
        if (value.header[key] !== baseline.header[key]) {
          patch[key] = value.header[key];
        }
      }
      if (Object.keys(patch).length === 0) return;
      if (onPersist) {
        onPersist(patch);
        return;
      }
      updateCharacter(characterId, patch);
    },
  });

  // Снимок для diff обновляется у чистого черновика: пока идёт правка,
  // внешняя правка заметок не затирается и не попадает в патч.
  React.useEffect(() => {
    if (!dirty) {
      baselineRef.current = {
        name: draft.name,
        header: { ...draft.header },
      };
    }
  }, [dirty, draft]);

  const name = draft.name;
  const headerData = draft.header;
  const setName = (next: string) =>
    setDraft((prev) => ({ ...prev, name: next }));
  const setHeaderData = (
    next: HeaderData | ((prev: HeaderData) => HeaderData),
  ) =>
    setDraft((prev) => ({
      ...prev,
      header: typeof next === 'function' ? next(prev.header) : next,
    }));

  return (
    <Accordion
      type="single"
      collapsible
      defaultValue="expanded"
      onValueChange={(val) => setIsOpen(val === 'expanded')}
      className={cn('flex-1', !isOpen && 'md:self-start')}
    >
      <AccordionItem value="expanded" className="border-0">
        <Card
          id={`${idp}character-info-card`}
          className={cn(
            'flex h-full flex-col overflow-hidden border-2',
            sheetGrids.infoCard,
          )}
        >
          <AccordionSectionHeader title={t('dnd.characterInfo')} />
          <AccordionContent>
            <CardContent className={cn(sheetGrids.metaGrid, 'p-4')}>
              <DetailField
                label={t('common.characterName')}
                value={name}
                editing={editMode}
                onChange={setName}
              />
              <DetailSelectField
                label={t('dnd.race')}
                value={headerData.race}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, race: v })}
                options={Object.keys(RACE_TRANSLATION_KEYS)}
                translationKeys={RACE_TRANSLATION_KEYS}
                t={t}
              />
              <DetailSelectField
                label={t('dnd.background')}
                value={headerData.background}
                editing={editMode}
                onChange={(v) =>
                  setHeaderData({ ...headerData, background: v })
                }
                options={Object.keys(BG_TRANSLATION_KEYS)}
                translationKeys={BG_TRANSLATION_KEYS}
                t={t}
              />
              <DetailSelectField
                label={t('dnd.alignment')}
                value={headerData.alignment}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, alignment: v })}
                options={Object.keys(ALIGNMENT_TRANSLATION_KEYS)}
                translationKeys={ALIGNMENT_TRANSLATION_KEYS}
                t={t}
              />
              <DetailField
                label={t('common.age')}
                value={headerData.age}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, age: v })}
              />
              <DetailField
                label={t('dnd.eyes')}
                value={headerData.eyes}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, eyes: v })}
              />
              <DetailField
                label={t('dnd.skin')}
                value={headerData.skin}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, skin: v })}
              />
              <DetailField
                label={t('common.height')}
                value={headerData.height}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, height: v })}
              />
              <DetailField
                label={t('common.weight')}
                value={headerData.weight}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, weight: v })}
              />
              <DetailField
                label={t('dnd.hairFur')}
                value={headerData.hair}
                editing={editMode}
                onChange={(v) => setHeaderData({ ...headerData, hair: v })}
              />
              {(shareAccess?.backstory !== false ||
                shareAccess?.notes !== false) && (
                <div
                  className={cn(sheetGrids.metaSpanAll, 'mt-2 border-t pt-4')}
                >
                  <Accordion type="multiple" className="w-full">
                    {shareAccess?.backstory !== false && (
                      <AccordionItem value="backstory" className="border-b-0">
                        <AccordionTrigger className="py-2 font-semibold hover:no-underline max-md:min-h-10">
                          {t('common.backstory')}
                        </AccordionTrigger>
                        <AccordionContent className="pt-2">
                          {editMode ? (
                            <Textarea
                              value={headerData.backstory}
                              onChange={(e) =>
                                setHeaderData({
                                  ...headerData,
                                  backstory: e.target.value,
                                })
                              }
                              aria-label={t('common.backstory')}
                              placeholder={t('dnd.backstoryPlaceholder')}
                              className="min-h-[150px] text-sm"
                            />
                          ) : (
                            <p className="text-muted-foreground text-sm whitespace-pre-wrap">
                              {headerData.backstory || '-'}
                            </p>
                          )}
                        </AccordionContent>
                      </AccordionItem>
                    )}
                    {shareAccess?.notes !== false && (
                      <AccordionItem value="notes" className="border-b-0">
                        <AccordionTrigger className="py-2 font-semibold hover:no-underline max-md:min-h-10">
                          {t('common.notes')}
                        </AccordionTrigger>
                        <AccordionContent className="pt-2">
                          {editMode ? (
                            <Textarea
                              value={headerData.notes}
                              onChange={(e) =>
                                setHeaderData({
                                  ...headerData,
                                  notes: e.target.value,
                                })
                              }
                              aria-label={t('common.notes')}
                              placeholder={t('dnd.generalNotesPlaceholder')}
                              className="min-h-[100px] text-sm"
                            />
                          ) : (
                            <p className="text-muted-foreground text-sm whitespace-pre-wrap">
                              {headerData.notes || '-'}
                            </p>
                          )}
                        </AccordionContent>
                      </AccordionItem>
                    )}
                  </Accordion>
                </div>
              )}
            </CardContent>
          </AccordionContent>
        </Card>
      </AccordionItem>
    </Accordion>
  );
}
