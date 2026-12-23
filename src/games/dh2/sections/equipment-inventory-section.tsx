// src/games/dh2/sections/equipment-inventory-section.tsx
'use client';

import * as React from 'react';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { ChevronDown, Info as InfoIcon, Plus, Trash2 } from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  SortableDropZone,
  SortableItem,
  SortableRows,
  useCharacterContext,
  useSectionDraft,
  useSheetCollapse,
  useTranslation,
} from '@/games/plugin-host';
import { moveItem } from '@/games/shared/collection';
import { cn } from '@/lib/utils';

import { ARMOR_TYPES, normalizeArmorType } from '../armor-types';
import {
  carriedWeightBreakdown,
  carryLimits,
  formatKg,
  isEncumbered,
} from '../carry';
import { statBonus, statTotal } from '../dh-stats';
import { readQuantity, readStatus, readWeight } from '../inventory';
import { IconTrigger, PhoneSectionToggle } from '../kit';
import {
  ArmorPiece,
  BodyPart,
  MeleeWeapon,
  RangedWeapon,
  type DarkHeresyEquipment,
  type DH2Carry,
  type DH2Character,
  type InventoryItem,
} from '../types';
import { parseWeightKg } from '../weight';
import { CarrySummary } from './carry-summary';
import { CustomResourceCounter } from './custom-resource-counter';
import { RequisitionBlock } from './requisition-block';

const defaultEquipment = {
  armor: {
    Head: null,
    'Right arm': null,
    Body: null,
    'Left arm': null,
    'Right leg': null,
    'Left leg': null,
  },
  weapons: { melee: [], ranged: [] },
};

/** Разбор чисел инвентаря: пустое поле — «не задано», отрицательное — 0. */
function parseQuantity(value: string): number | undefined {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(1, parsed);
}

function parseWeight(value: string): number | undefined {
  const parsed = Number.parseFloat(value.replace(',', '.'));
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, parsed);
}

/** Вес — один знак после запятой, если он не целый. */
function formatWeight(value: number | undefined): string {
  if (value === undefined) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

type WeaponLike = { id: string; name: string; equipped?: boolean };

/**
 * id пустых зон оружия. Префикс отделяет их от id карточек: по id зоны
 * `SortableRows` понимает, что бросок был не на строку, а в пустую группу.
 */
const MELEE_EQUIPPED_DROP_ZONE = 'melee-equipped-drop-zone';
const MELEE_UNEQUIPPED_DROP_ZONE = 'melee-unequipped-drop-zone';
const RANGED_EQUIPPED_DROP_ZONE = 'ranged-equipped-drop-zone';
const RANGED_UNEQUIPPED_DROP_ZONE = 'ranged-unequipped-drop-zone';

/**
 * Перестановка оружия в видимом порядке и обратно в сгруппированный массив:
 * снаряжённые сверху, затем «не экипировано». Элемент, брошенный на другую
 * группу, получает её флаг `equipped`; скрытые (свёрнутые) остаются в конце.
 */
function reorderWeaponGroup<T extends WeaponLike>(
  all: readonly T[],
  visible: readonly T[],
  from: number,
  to: number,
): T[] | null {
  const moved = visible[from];
  const target = visible[to];
  if (!moved || !target) return null;
  const reordered = moveItem(visible, from, to).map((weapon) =>
    weapon.id === moved.id
      ? { ...weapon, equipped: Boolean(target.equipped) }
      : weapon,
  );
  const hidden = all.filter(
    (weapon) => !visible.some((item) => item.id === weapon.id),
  );
  return [
    ...reordered.filter((weapon) => weapon.equipped),
    ...reordered.filter((weapon) => !weapon.equipped),
    ...hidden,
  ];
}

const WeightInput = ({
  value,
  onChange,
  className,
  ariaLabel,
}: {
  value?: string;
  onChange: (value: string) => void;
  className?: string;
  ariaLabel: string;
}) => (
  <Input
    type="number"
    min={0}
    step={0.1}
    inputMode="decimal"
    placeholder="0.0"
    aria-label={ariaLabel}
    value={parseWeightKg(value) ?? ''}
    onChange={(event) => onChange(event.target.value)}
    className={className}
  />
);

/**
 * Пустая группа оружия в просмотре: нейтральная надпись вместо dashed-зоны,
 * которая нужна только как цель броска в правке.
 */
function EmptyWeaponGroup({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-sm italic">
      {children}
    </p>
  );
}

interface EquipmentInventorySectionProps {
  character: DH2Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
}

/** Черновик секции: броня и оружие, инвентарь и заметка к переносу. */
type EquipmentDraft = {
  equipment: DarkHeresyEquipment;
  inventory: InventoryItem[];
  carry: DH2Carry;
};

export function EquipmentInventorySection({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
}: EquipmentInventorySectionProps) {
  const { updateCharacter, editMode, setEditMode, hideNotes, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();

  // Новый элемент рендерится только в раскрытом «Не экипировано»:
  // после добавления раскрываем нужный аккордеон, иначе клик по кнопке
  // выглядит как «ничего не произошло».
  const [openWeaponSlot, setOpenWeaponSlot] = React.useState<
    'melee' | 'ranged' | null
  >(null);
  const [isEquipmentSectionOpen, setIsEquipmentSectionOpen] =
    useSheetCollapse('equipment-section');
  const [isInventorySectionOpen, setIsInventorySectionOpen] =
    useSheetCollapse('inventory-section');
  const [isArmorExpanded, setIsArmorExpanded] = React.useState(false);
  const [newInventoryItem, setNewInventoryItem] = React.useState('');

  const source = React.useMemo<EquipmentDraft>(
    () => ({
      equipment: character.equipment ?? defaultEquipment,
      inventory: character.inventory ?? [],
      carry: character.carry ?? {},
    }),
    [character.equipment, character.inventory, character.carry],
  );

  // Сохранение — один патч на секцию: последовательные записи брони, оружия
  // и инвентаря от одного снимка затирали бы друг друга. Пустые имена —
  // нетронутые Add: в файл они не попадают.
  const { draft, setDraft, flush } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      const melee = (value.equipment.weapons?.melee ?? []).filter(
        (weapon) => weapon.name.trim() !== '',
      );
      const ranged = (value.equipment.weapons?.ranged ?? []).filter(
        (weapon) => weapon.name.trim() !== '',
      );
      const equipment: DarkHeresyEquipment = {
        ...value.equipment,
        weapons: { ...value.equipment.weapons, melee, ranged },
      };
      const inventory = value.inventory.filter(
        (item) => item.name.trim() !== '',
      );
      const patch: Partial<DH2Character> = {};
      if (JSON.stringify(equipment) !== JSON.stringify(source.equipment)) {
        patch.equipment = equipment;
      }
      if (JSON.stringify(inventory) !== JSON.stringify(source.inventory)) {
        patch.inventory = inventory;
      }
      if (JSON.stringify(value.carry) !== JSON.stringify(source.carry)) {
        patch.carry = value.carry;
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  /** В правке изменения идут в черновик, в просмотре — сразу в лист. */
  const updateEquipment = (
    updater: (equipment: DarkHeresyEquipment) => DarkHeresyEquipment,
  ) => {
    if (readOnly) return;
    if (editMode) {
      setDraft((prev) => ({ ...prev, equipment: updater(prev.equipment) }));
      return;
    }
    updateCharacter(character.id, { equipment: updater(draft.equipment) });
  };

  const updateInventory = (
    updater: (inventory: InventoryItem[]) => InventoryItem[],
  ) => {
    if (readOnly) return;
    if (editMode) {
      setDraft((prev) => ({ ...prev, inventory: updater(prev.inventory) }));
      return;
    }
    updateCharacter(character.id, { inventory: updater(draft.inventory) });
  };

  /** Общая часть: видимый список оружия -> сгруппированный массив. */
  const applyWeaponMove = (
    kind: 'melee' | 'ranged',
    next: ReturnType<typeof reorderWeaponGroup>,
  ) => {
    if (!next) return;
    updateEquipment((equipment) => ({
      ...equipment,
      weapons: { ...equipment.weapons, [kind]: next },
    }));
  };

  const reorderMeleeWeapons = (from: number, to: number) =>
    applyWeaponMove(
      'melee',
      reorderWeaponGroup(meleeWeaponsAll, meleeWeaponVisible, from, to),
    );

  const reorderRangedWeapons = (from: number, to: number) =>
    applyWeaponMove(
      'ranged',
      reorderWeaponGroup(rangedWeaponsAll, rangedWeaponVisible, from, to),
    );

  /**
   * Порядок предметов — часть листа, но ручка перетаскивания есть только в
   * правке: в просмотре строки статичны, поэтому перестановка копится в
   * черновике.
   */
  const reorderInventory = (from: number, to: number) => {
    updateInventory((inventory) => moveItem(inventory, from, to));
  };

  const handleArmorChange = (
    part: BodyPart,
    field: keyof ArmorPiece,
    value: string,
  ) => {
    updateEquipment((equipment) => {
      const newArmor = { ...equipment.armor };
      const currentPiece = newArmor[part]
        ? { ...newArmor[part]! }
        : { ap: 0, type: '', mods: '', quality: '' };
      if (field === 'ap') currentPiece.ap = parseInt(value, 10) || 0;
      else Object.assign(currentPiece, { [field]: value });
      newArmor[part] = currentPiece;
      return { ...equipment, armor: newArmor };
    });
  };

  const handleMeleeWeaponChange = (
    weaponId: string,
    field: keyof Omit<MeleeWeapon, 'id'>,
    value: string | boolean,
  ) => {
    updateEquipment((equipment) => ({
      ...equipment,
      weapons: {
        ...equipment.weapons,
        melee: (equipment.weapons?.melee ?? []).map((weapon) =>
          weapon.id === weaponId ? { ...weapon, [field]: value } : weapon,
        ),
      },
    }));
  };

  /** Add из просмотра: включает правку и кладёт пустую строку в черновик. */
  const addMeleeWeapon = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    const newWeapon: MeleeWeapon = {
      id: `melee-${Date.now()}`,
      name: '',
      type: '',
      range: '',
      penetration: '',
      damage: '',
      traits: '',
      notes: '',
      equipped: false,
    };
    setDraft((prev) => ({
      ...prev,
      equipment: {
        ...prev.equipment,
        weapons: {
          ...prev.equipment.weapons,
          melee: [...(prev.equipment.weapons?.melee ?? []), newWeapon],
        },
      },
    }));
    // Пустое имя не ждёт паузы: save отфильтрует строку и снимет dirty.
    flush();
    setOpenWeaponSlot('melee');
  };

  const removeMeleeWeapon = (weaponId: string) => {
    updateEquipment((equipment) => ({
      ...equipment,
      weapons: {
        ...equipment.weapons,
        melee: (equipment.weapons?.melee ?? []).filter(
          (weapon) => weapon.id !== weaponId,
        ),
      },
    }));
  };

  const handleRangedWeaponChange = (
    weaponId: string,
    field: keyof Omit<RangedWeapon, 'id'>,
    value: string | number | boolean,
  ) => {
    updateEquipment((equipment) => ({
      ...equipment,
      weapons: {
        ...equipment.weapons,
        ranged: (equipment.weapons?.ranged ?? []).map((weapon) => {
          if (weapon.id !== weaponId) return weapon;
          const updated = { ...weapon };
          if (field === 'clip' || field === 'clipSize')
            Object.assign(updated, {
              [field]: parseInt(value as string, 10) || 0,
            });
          else Object.assign(updated, { [field]: value });
          return updated;
        }),
      },
    }));
  };

  const addRangedWeapon = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    const newWeapon: RangedWeapon = {
      id: `ranged-${Date.now()}`,
      name: '',
      type: '',
      range: '',
      penetration: '',
      rof: '',
      damage: '',
      clip: 0,
      clipSize: 0,
      reload: '',
      traits: '',
      notes: '',
      equipped: false,
    };
    setDraft((prev) => ({
      ...prev,
      equipment: {
        ...prev.equipment,
        weapons: {
          ...prev.equipment.weapons,
          ranged: [...(prev.equipment.weapons?.ranged ?? []), newWeapon],
        },
      },
    }));
    flush();
    setOpenWeaponSlot('ranged');
  };

  const removeRangedWeapon = (weaponId: string) => {
    updateEquipment((equipment) => ({
      ...equipment,
      weapons: {
        ...equipment.weapons,
        ranged: (equipment.weapons?.ranged ?? []).filter(
          (weapon) => weapon.id !== weaponId,
        ),
      },
    }));
  };

  const addInventoryItem = () => {
    const name = newInventoryItem.trim();
    if (name === '') return;
    setDraft((prev) => ({
      ...prev,
      inventory: [
        ...prev.inventory,
        {
          id: `new-inv-${Date.now()}`,
          name,
          status: 'default',
          notes: '',
          quantity: 1,
        },
      ],
    }));
    setNewInventoryItem('');
  };

  /** Add из просмотра: пустая строка, имя вводится уже в правке. */
  const addEmptyInventoryItem = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    setDraft((prev) => ({
      ...prev,
      inventory: [
        ...prev.inventory,
        {
          id: `new-inv-${Date.now()}`,
          name: '',
          status: 'default',
          notes: '',
          quantity: 1,
        },
      ],
    }));
    flush();
  };

  const updateInventoryItem = (
    itemId: string,
    patch: Partial<InventoryItem>,
  ) => {
    updateInventory((inventory) =>
      inventory.map((item) =>
        item.id === itemId ? { ...item, ...patch } : item,
      ),
    );
  };

  const removeInventoryItem = (itemId: string) => {
    updateInventory((inventory) =>
      inventory.filter((item) => item.id !== itemId),
    );
  };

  const bodyParts: BodyPart[] = [
    'Head',
    'Right arm',
    'Left arm',
    'Body',
    'Right leg',
    'Left leg',
  ];
  const bodyPartLocations: Record<BodyPart, string> = {
    Head: '1-10',
    'Right arm': '11-20',
    'Left arm': '21-30',
    Body: '31-70',
    'Right leg': '71-85',
    'Left leg': '86-00',
  };

  const bodyPartTranslations: Record<BodyPart, string> = {
    Head: t('dh2.armorHead'),
    'Right arm': t('dh2.armorRightArm'),
    'Left arm': t('dh2.armorLeftArm'),
    Body: t('dh2.armorBody'),
    'Right leg': t('dh2.armorRightLeg'),
    'Left leg': t('dh2.armorLeftLeg'),
  };

  const ARMOR_TYPE_OPTIONS = ARMOR_TYPES.map((type) => ({
    value: type,
    label: t(`dh2.armorType${type}`),
  }));
  // Helper to translate armor type for display
  const displayArmorType = (type: string | undefined | null) => {
    const normalized = normalizeArmorType(type);
    if (!normalized) return '-';
    const translationKey = `dh2.armorType${normalized}`;
    const translated = t(translationKey);
    return translated === translationKey ? normalized : translated;
  };

  // В 2e качество брони — те же четыре ступени, что у Реквизиции;
  // старые Cheap/Master-Crafted из листов DH1-стиля сводим к Poor/Best.
  const ARMOR_QUALITY_ALIASES: Readonly<Record<string, string>> = {
    Cheap: 'Poor',
    'Master-Crafted': 'Best',
  };
  const normalizeArmorQuality = (
    quality: string | undefined | null,
  ): string | undefined => {
    if (!quality) return undefined;
    return ARMOR_QUALITY_ALIASES[quality] ?? quality;
  };
  // Helper to translate armor quality for display
  const displayQuality = (quality: string | undefined | null) => {
    const normalized = normalizeArmorQuality(quality);
    if (!normalized || normalized === 'none') return '-';
    const translationKey = `dh2.armorQuality${normalized.replace('-', '')}`;
    const translated = t(translationKey);
    return translated === translationKey ? normalized : translated;
  };
  // Radix Select не принимает пустой value: элемент с value='' не выбирается
  // и роняет Select. Поэтому «нет значения» — это явный 'none'.
  const ARMOR_QUALITY_OPTIONS = [
    { value: 'none', label: t('dh2.armorQualityNone') },
    { value: 'Poor', label: t('dh2.armorQualityPoor') },
    { value: 'Common', label: t('dh2.armorQualityCommon') },
    { value: 'Good', label: t('dh2.armorQualityGood') },
    { value: 'Best', label: t('dh2.armorQualityBest') },
  ];

  const currentEquipment = draft.equipment;
  const currentInventory = draft.inventory;
  const inventoryIds = currentInventory.map((item) => item.id);
  const inventoryLabels = Object.fromEntries(
    currentInventory.map((item) => [item.id, item.name]),
  );
  const strengthTotal = statTotal(
    character.stats?.strength,
    character.statUpgrades?.strength,
  );
  const toughnessTotal = statTotal(
    character.stats?.toughness,
    character.statUpgrades?.toughness,
  );
  const strengthBonus = statBonus(strengthTotal);
  const toughnessBonus = statBonus(toughnessTotal);
  const carryValues = carryLimits(strengthBonus + toughnessBonus);
  const carryBreakdown = carriedWeightBreakdown({
    inventory: currentInventory,
    equipment: currentEquipment,
  });
  const carriedWeightValue = carryBreakdown.total;
  const carryEncumbered = isEncumbered(carriedWeightValue, carryValues.carry);
  const equippedMeleeWeapons = (currentEquipment.weapons?.melee ?? []).filter(
    (w) => w.equipped,
  );
  const unequippedMeleeWeapons = (currentEquipment.weapons?.melee ?? []).filter(
    (w) => !w.equipped,
  );
  const equippedRangedWeapons = (currentEquipment.weapons?.ranged ?? []).filter(
    (w) => w.equipped,
  );
  const unequippedRangedWeapons = (
    currentEquipment.weapons?.ranged ?? []
  ).filter((w) => w.equipped === false || w.equipped === undefined);
  // Видимый порядок для перетаскивания: снаряжённые, затем раскрытые
  // «не экипировано». Свёрнутая группа не даёт строк-целей, но пустая
  // группа в правке всё равно принимает бросок через dashed-зону.
  const meleeWeaponsAll = currentEquipment.weapons?.melee ?? [];
  const rangedWeaponsAll = currentEquipment.weapons?.ranged ?? [];
  const meleeWeaponVisible = [
    ...equippedMeleeWeapons,
    ...(openWeaponSlot === 'melee' ? unequippedMeleeWeapons : []),
  ];
  const rangedWeaponVisible = [
    ...equippedRangedWeapons,
    ...(openWeaponSlot === 'ranged' ? unequippedRangedWeapons : []),
  ];
  const meleeWeaponIds = meleeWeaponVisible.map((w) => w.id);
  const rangedWeaponIds = rangedWeaponVisible.map((w) => w.id);
  // Анонс зоны — имя группы, а не подсказка на её рамке: скринридер
  // сообщает, куда именно уедет оружие.
  const dropZoneLabels = {
    [MELEE_EQUIPPED_DROP_ZONE]: t('dh2.equipped'),
    [MELEE_UNEQUIPPED_DROP_ZONE]: t('dh2.notEquipped'),
    [RANGED_EQUIPPED_DROP_ZONE]: t('dh2.equipped'),
    [RANGED_UNEQUIPPED_DROP_ZONE]: t('dh2.notEquipped'),
  };
  const meleeWeaponLabels = {
    ...Object.fromEntries(meleeWeaponsAll.map((w) => [w.id, w.name])),
    ...dropZoneLabels,
  };
  const rangedWeaponLabels = {
    ...Object.fromEntries(rangedWeaponsAll.map((w) => [w.id, w.name])),
    ...dropZoneLabels,
  };
  // Пустая группа в правке — dashed-зона: у неё нет карточки, на которую
  // можно бросить, поэтому место группы регистрируется отдельной целью.
  // В просмотре и у гостя зона не нужна: ручек нет, а пустая группа
  // показывает нейтральную надпись вместо приглашения к перетаскиванию.
  const showWeaponDropZones = editMode && !readOnly;
  const meleeDropZoneIds = showWeaponDropZones
    ? [
        ...(equippedMeleeWeapons.length === 0
          ? [MELEE_EQUIPPED_DROP_ZONE]
          : []),
        ...(unequippedMeleeWeapons.length === 0
          ? [MELEE_UNEQUIPPED_DROP_ZONE]
          : []),
      ]
    : [];
  const rangedDropZoneIds = showWeaponDropZones
    ? [
        ...(equippedRangedWeapons.length === 0
          ? [RANGED_EQUIPPED_DROP_ZONE]
          : []),
        ...(unequippedRangedWeapons.length === 0
          ? [RANGED_UNEQUIPPED_DROP_ZONE]
          : []),
      ]
    : [];

  /**
   * Бросок в пустую группу: флаг `equipped` берётся у зоны, а не у соседней
   * карточки. Пересобираем порядок группами — иначе снятое с экипировки
   * оружие осталось бы в середине снаряжённого списка.
   */
  const dropWeaponIntoGroup = (
    kind: 'melee' | 'ranged',
    weaponId: string,
    equipped: boolean,
  ) => {
    const all = kind === 'melee' ? meleeWeaponsAll : rangedWeaponsAll;
    if (!all.some((weapon) => weapon.id === weaponId)) return;
    const updated = all.map((weapon) =>
      weapon.id === weaponId ? { ...weapon, equipped } : weapon,
    );
    applyWeaponMove(kind, [
      ...updated.filter((weapon) => weapon.equipped),
      ...updated.filter((weapon) => !weapon.equipped),
    ]);
    if (!equipped) {
      // Карточка уходит в свёрнутую группу: раскрываем её, иначе бросок
      // выглядит как «оружие исчезло» из листа.
      setOpenWeaponSlot(kind);
    }
  };

  return (
    <>
      <div
        className={cn(
          isPhoneView &&
            activeCompactSection !== 'equipment-section' &&
            'hidden',
        )}
      >
        <Collapsible
          id="equipment-section"
          open={isEquipmentSectionOpen}
          onOpenChange={setIsEquipmentSectionOpen}
          className={cn(
            'overflow-hidden rounded-lg border',
            isPhoneView && 'bg-card',
          )}
        >
          <div className="flex items-center border-b pr-4">
            <h3 className="font-headline flex-1 px-6 py-4 text-lg leading-none font-semibold tracking-tight">
              {t('dh2.equipment')}
            </h3>
            <IconTrigger
              open={isEquipmentSectionOpen}
              label={t('dh2.toggleEquipment')}
            />
          </div>
          <CollapsibleContent>
            <div className={cn('space-y-6', isCompactView ? 'p-3' : 'p-6')}>
              <RequisitionBlock character={character} />
              <div>
                <Collapsible
                  open={!isPhoneView || isArmorExpanded}
                  onOpenChange={setIsArmorExpanded}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <PhoneSectionToggle
                      open={isArmorExpanded}
                      label={t('dh2.armor')}
                      disabled={!isPhoneView}
                    />
                  </div>
                  <CollapsibleContent
                    forceMount={!isPhoneView ? true : undefined}
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {bodyParts.map((part) => {
                        const armorPiece = currentEquipment.armor[part];
                        const translatedName = bodyPartTranslations[part];
                        return (
                          <div
                            key={part}
                            className="bg-background/50 space-y-2 rounded-lg border p-3"
                          >
                            <h5 className="font-semibold">
                              {translatedName} ({bodyPartLocations[part]})
                            </h5>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                              {editMode ? (
                                <>
                                  <div className="space-y-1">
                                    <Label>{t('dh2.armorAp')}</Label>
                                    <Input
                                      aria-label={`${translatedName}: ${t('dh2.armorAp')}`}
                                      type="number"
                                      className="h-7 text-xs"
                                      value={
                                        armorPiece?.ap === 0
                                          ? ''
                                          : (armorPiece?.ap ?? '')
                                      }
                                      onChange={(e) =>
                                        handleArmorChange(
                                          part,
                                          'ap',
                                          e.target.value,
                                        )
                                      }
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label>{t('dh2.armorType')}</Label>
                                    <Select
                                      value={normalizeArmorType(
                                        armorPiece?.type,
                                      )}
                                      onValueChange={(value) =>
                                        handleArmorChange(part, 'type', value)
                                      }
                                    >
                                      <SelectTrigger
                                        aria-label={`${translatedName}: ${t('dh2.armorType')}`}
                                        className="h-7 text-xs"
                                      >
                                        <SelectValue
                                          placeholder={t('dh2.armorType')}
                                        />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ARMOR_TYPE_OPTIONS.map((option) => (
                                          <SelectItem
                                            key={option.value}
                                            value={option.value}
                                          >
                                            {option.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  <div className="col-span-2 space-y-1">
                                    <Label>{t('dh2.armorMods')}</Label>
                                    <Input
                                      aria-label={`${translatedName}: ${t('dh2.armorMods')}`}
                                      className="h-7 text-xs"
                                      value={armorPiece?.mods ?? ''}
                                      onChange={(e) =>
                                        handleArmorChange(
                                          part,
                                          'mods',
                                          e.target.value,
                                        )
                                      }
                                    />
                                  </div>
                                  <div className="col-span-2 space-y-1">
                                    <Label>{t('dh2.armorQuality')}</Label>
                                    <Select
                                      value={
                                        normalizeArmorQuality(
                                          armorPiece?.quality,
                                        ) ?? 'none'
                                      }
                                      onValueChange={(value) =>
                                        handleArmorChange(
                                          part,
                                          'quality',
                                          value,
                                        )
                                      }
                                    >
                                      <SelectTrigger
                                        aria-label={`${translatedName}: ${t('dh2.armorQuality')}`}
                                        className="h-7 text-xs"
                                      >
                                        <SelectValue
                                          placeholder={t('dh2.armorQuality')}
                                        />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ARMOR_QUALITY_OPTIONS.map((option) => (
                                          <SelectItem
                                            key={option.value}
                                            value={option.value}
                                          >
                                            {option.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                  <div className="space-y-1">
                                    <Label>
                                      {t('dh2.inventoryWeightUnit')}
                                    </Label>
                                    <WeightInput
                                      value={armorPiece?.weight}
                                      onChange={(next) =>
                                        handleArmorChange(part, 'weight', next)
                                      }
                                      className="h-7 text-xs"
                                      ariaLabel={t('dh2.inventoryWeightUnit')}
                                    />
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh2.armorAp')}:
                                    </strong>{' '}
                                    {armorPiece?.ap ?? '-'}
                                  </div>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh2.armorType')}:
                                    </strong>{' '}
                                    {displayArmorType(armorPiece?.type)}
                                  </div>
                                  <div className="col-span-2">
                                    <strong className="text-muted-foreground">
                                      {t('dh2.armorMods')}:
                                    </strong>{' '}
                                    {armorPiece?.mods ?? '-'}
                                  </div>
                                  <div className="col-span-2">
                                    <strong className="text-muted-foreground">
                                      {t('dh2.armorQuality')}:
                                    </strong>{' '}
                                    {displayQuality(armorPiece?.quality)}
                                  </div>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh2.inventoryWeightUnit')}:
                                    </strong>{' '}
                                    {armorPiece?.weight || '-'}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </div>
              <SortableRows
                ids={meleeWeaponIds}
                labelById={meleeWeaponLabels}
                onReorder={reorderMeleeWeapons}
                dropZoneIds={meleeDropZoneIds}
                onDropOnZone={(weaponId, zoneId) =>
                  dropWeaponIntoGroup(
                    'melee',
                    weaponId,
                    zoneId === MELEE_EQUIPPED_DROP_ZONE,
                  )
                }
              >
                <div className="space-y-4" data-testid="melee-weapons">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="text-lg font-semibold">
                        {t('dh2.meleeWeapons')}
                      </h4>
                    </div>
                    {!readOnly && (
                      <Button
                        data-testid="add-melee-weapon"
                        onClick={addMeleeWeapon}
                        size="sm"
                        className="mb-2 w-full"
                      >
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}{' '}
                        {t('dh2.meleeWeapons')}
                      </Button>
                    )}

                    <div className="space-y-2">
                      {equippedMeleeWeapons.map((weapon) => (
                        <SortableItem
                          key={weapon.id}
                          id={weapon.id}
                          label={weapon.name}
                        >
                          {(handle) => (
                            <div className="bg-background/50 space-y-2 rounded-lg border p-3">
                              <div className="flex items-start justify-between">
                                {handle}
                                {editMode ? (
                                  <Input
                                    aria-label={t('common.name')}
                                    value={weapon.name}
                                    placeholder={t('dh2.newMeleeWeapon')}
                                    onChange={(e) =>
                                      handleMeleeWeaponChange(
                                        weapon.id,
                                        'name',
                                        e.target.value,
                                      )
                                    }
                                    className="h-8 text-sm font-semibold"
                                  />
                                ) : (
                                  <h5 className="text-sm font-semibold break-words">
                                    {weapon.name}
                                  </h5>
                                )}
                                <div className="ml-2 flex shrink-0 items-center gap-1">
                                  {!hideNotes && (
                                    <Popover>
                                      <PopoverTrigger asChild>
                                        <Button
                                          variant={
                                            weapon.notes ? 'secondary' : 'ghost'
                                          }
                                          size="icon-sm-touch"
                                          aria-label={`${t('common.notesFor')} ${weapon.name}`}
                                        >
                                          <InfoIcon className="h-4 w-4" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-64">
                                        <Label className="mb-2 block text-xs">
                                          {t('common.notesFor')} {weapon.name}
                                        </Label>
                                        <Textarea
                                          defaultValue={weapon.notes || ''}
                                          {...(editMode
                                            ? {
                                                onChange: (e) =>
                                                  handleMeleeWeaponChange(
                                                    weapon.id,
                                                    'notes',
                                                    e.target.value,
                                                  ),
                                              }
                                            : {
                                                onBlur: (e) =>
                                                  handleMeleeWeaponChange(
                                                    weapon.id,
                                                    'notes',
                                                    e.target.value,
                                                  ),
                                              })}
                                          placeholder={t(
                                            'dh2.addNotesPlaceholder',
                                          )}
                                          className="mt-2 min-h-[100px] text-sm"
                                        />
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                  {editMode && (
                                    <Button
                                      variant="ghost"
                                      size="icon-sm-touch"
                                      aria-label={
                                        weapon.name
                                          ? `${t('common.delete')}: ${weapon.name}`
                                          : t('common.delete')
                                      }
                                      onClick={() =>
                                        removeMeleeWeapon(weapon.id)
                                      }
                                    >
                                      <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                {editMode ? (
                                  <>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponType')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponType')}
                                        value={weapon.type}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'type',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponRange')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponRange')}
                                        value={weapon.range}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'range',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponDamage')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponDamage')}
                                        value={weapon.damage}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'damage',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponPenetration')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponPenetration')}
                                        value={weapon.penetration}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'penetration',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="col-span-2 space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponTraits')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponTraits')}
                                        value={weapon.traits}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'traits',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      <Label>
                                        {t('dh2.inventoryWeightUnit')}
                                      </Label>
                                      <WeightInput
                                        value={weapon.weight}
                                        onChange={(next) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'weight',
                                            next,
                                          )
                                        }
                                        className="h-7 text-xs"
                                        ariaLabel={t('dh2.inventoryWeightUnit')}
                                      />
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponType')}:
                                      </strong>{' '}
                                      {weapon.type || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponRange')}:
                                      </strong>{' '}
                                      {weapon.range || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponDamage')}:
                                      </strong>{' '}
                                      {weapon.damage || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponPenetration')}:
                                      </strong>{' '}
                                      {weapon.penetration || '-'}
                                    </div>
                                    <div className="col-span-2">
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponTraits')}:
                                      </strong>{' '}
                                      <span className="break-words">
                                        {weapon.traits || '-'}
                                      </span>
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.inventoryWeightUnit')}:
                                      </strong>{' '}
                                      {weapon.weight || '-'}
                                    </div>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center space-x-2 pt-2">
                                <Checkbox
                                  checked={!!weapon.equipped}
                                  aria-label={t('dh2.equipped')}
                                  onCheckedChange={(c) =>
                                    handleMeleeWeaponChange(
                                      weapon.id,
                                      'equipped',
                                      !!c,
                                    )
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh2.equipped')}
                                </Label>
                              </div>
                            </div>
                          )}
                        </SortableItem>
                      ))}
                      {equippedMeleeWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={MELEE_EQUIPPED_DROP_ZONE}>
                            {t('dh2.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh2.noWeapons')}
                          </EmptyWeaponGroup>
                        ))}
                    </div>
                  </div>
                  <Accordion
                    type="single"
                    collapsible
                    className="w-full"
                    value={openWeaponSlot === 'melee' ? 'unequipped-melee' : ''}
                    onValueChange={(value) =>
                      setOpenWeaponSlot(
                        value === 'unequipped-melee' ? 'melee' : null,
                      )
                    }
                  >
                    <AccordionItem
                      value="unequipped-melee"
                      className="border-b-0"
                    >
                      <AccordionPrimitive.Header className="flex w-full">
                        <AccordionPrimitive.Trigger
                          data-testid="unequipped-melee-trigger"
                          className="flex flex-1 items-center justify-between py-2 text-sm font-medium [&[data-state=open]>svg]:rotate-180"
                        >
                          <span>
                            {t('dh2.notEquipped')} (
                            <span className="text-muted-foreground">
                              {unequippedMeleeWeapons.length}
                            </span>
                            )
                          </span>
                          <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200" />
                        </AccordionPrimitive.Trigger>
                      </AccordionPrimitive.Header>
                      <AccordionContent>
                        <div className="space-y-2">
                          {unequippedMeleeWeapons.map((weapon) => (
                            <SortableItem
                              key={weapon.id}
                              id={weapon.id}
                              label={weapon.name}
                            >
                              {(handle) => (
                                <div className="bg-background/50 space-y-2 rounded-lg border p-3">
                                  <div className="flex items-start justify-between">
                                    {handle}
                                    {editMode ? (
                                      <Input
                                        aria-label={t('common.name')}
                                        value={weapon.name}
                                        placeholder={t('dh2.newMeleeWeapon')}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'name',
                                            e.target.value,
                                          )
                                        }
                                        className="h-8 text-sm font-semibold"
                                      />
                                    ) : (
                                      <h5 className="text-sm font-semibold break-words">
                                        {weapon.name}
                                      </h5>
                                    )}
                                    <div className="ml-2 flex shrink-0 items-center gap-1">
                                      {!hideNotes && (
                                        <Popover>
                                          <PopoverTrigger asChild>
                                            <Button
                                              variant={
                                                weapon.notes
                                                  ? 'secondary'
                                                  : 'ghost'
                                              }
                                              size="icon-sm-touch"
                                              aria-label={`${t('common.notesFor')} ${weapon.name}`}
                                            >
                                              <InfoIcon className="h-4 w-4" />
                                            </Button>
                                          </PopoverTrigger>
                                          <PopoverContent className="w-64">
                                            <Label className="mb-2 block text-xs">
                                              {t('common.notesFor')}{' '}
                                              {weapon.name}
                                            </Label>
                                            <Textarea
                                              defaultValue={weapon.notes || ''}
                                              {...(editMode
                                                ? {
                                                    onChange: (e) =>
                                                      handleMeleeWeaponChange(
                                                        weapon.id,
                                                        'notes',
                                                        e.target.value,
                                                      ),
                                                  }
                                                : {
                                                    onBlur: (e) =>
                                                      handleMeleeWeaponChange(
                                                        weapon.id,
                                                        'notes',
                                                        e.target.value,
                                                      ),
                                                  })}
                                              placeholder={t(
                                                'dh2.addNotesPlaceholder',
                                              )}
                                              className="mt-2 min-h-[100px] text-sm"
                                            />
                                          </PopoverContent>
                                        </Popover>
                                      )}
                                      {editMode && (
                                        <Button
                                          variant="ghost"
                                          size="icon-sm-touch"
                                          aria-label={
                                            weapon.name
                                              ? `${t('common.delete')}: ${weapon.name}`
                                              : t('common.delete')
                                          }
                                          onClick={() =>
                                            removeMeleeWeapon(weapon.id)
                                          }
                                        >
                                          <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                    {editMode ? (
                                      <>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponType')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponType')}
                                            value={weapon.type}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'type',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponRange')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponRange')}
                                            value={weapon.range}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'range',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponDamage')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponDamage')}
                                            value={weapon.damage}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'damage',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponPenetration')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t(
                                              'dh2.weaponPenetration',
                                            )}
                                            value={weapon.penetration}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'penetration',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="col-span-2 space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponTraits')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponTraits')}
                                            value={weapon.traits}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'traits',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          <Label>
                                            {t('dh2.inventoryWeightUnit')}
                                          </Label>
                                          <WeightInput
                                            value={weapon.weight}
                                            onChange={(next) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'weight',
                                                next,
                                              )
                                            }
                                            className="h-7 text-xs"
                                            ariaLabel={t(
                                              'dh2.inventoryWeightUnit',
                                            )}
                                          />
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponType')}:
                                          </strong>{' '}
                                          {weapon.type || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponRange')}:
                                          </strong>{' '}
                                          {weapon.range || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponDamage')}:
                                          </strong>{' '}
                                          {weapon.damage || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponPenetration')}:
                                          </strong>{' '}
                                          {weapon.penetration || '-'}
                                        </div>
                                        <div className="col-span-2">
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponTraits')}:
                                          </strong>{' '}
                                          <span className="break-words">
                                            {weapon.traits || '-'}
                                          </span>
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.inventoryWeightUnit')}:
                                          </strong>{' '}
                                          {weapon.weight || '-'}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2 pt-2">
                                    <Checkbox
                                      checked={!!weapon.equipped}
                                      aria-label={t('dh2.equipped')}
                                      onCheckedChange={(c) =>
                                        handleMeleeWeaponChange(
                                          weapon.id,
                                          'equipped',
                                          !!c,
                                        )
                                      }
                                    />
                                    <Label className="text-xs">
                                      {t('dh2.equipped')}
                                    </Label>
                                  </div>
                                </div>
                              )}
                            </SortableItem>
                          ))}
                        </div>
                      </AccordionContent>
                      {unequippedMeleeWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={MELEE_UNEQUIPPED_DROP_ZONE}>
                            {t('dh2.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh2.noWeapons')}
                          </EmptyWeaponGroup>
                        ))}
                    </AccordionItem>
                  </Accordion>
                </div>
              </SortableRows>
              <SortableRows
                ids={rangedWeaponIds}
                labelById={rangedWeaponLabels}
                onReorder={reorderRangedWeapons}
                dropZoneIds={rangedDropZoneIds}
                onDropOnZone={(weaponId, zoneId) =>
                  dropWeaponIntoGroup(
                    'ranged',
                    weaponId,
                    zoneId === RANGED_EQUIPPED_DROP_ZONE,
                  )
                }
              >
                <div className="space-y-4" data-testid="ranged-weapons">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="text-lg font-semibold">
                        {t('dh2.rangedWeapons')}
                      </h4>
                    </div>
                    {!readOnly && (
                      <Button
                        data-testid="add-ranged-weapon"
                        onClick={addRangedWeapon}
                        size="sm"
                        className="mb-2 w-full"
                      >
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}{' '}
                        {t('dh2.rangedWeapons')}
                      </Button>
                    )}

                    <div className="space-y-2">
                      {equippedRangedWeapons.map((weapon) => (
                        <SortableItem
                          key={weapon.id}
                          id={weapon.id}
                          label={weapon.name}
                        >
                          {(handle) => (
                            <div className="bg-background/50 space-y-2 rounded-lg border p-3">
                              <div className="flex items-start justify-between">
                                {handle}
                                {editMode ? (
                                  <Input
                                    aria-label={t('common.name')}
                                    value={weapon.name}
                                    placeholder={t('dh2.newRangedWeapon')}
                                    onChange={(e) =>
                                      handleRangedWeaponChange(
                                        weapon.id,
                                        'name',
                                        e.target.value,
                                      )
                                    }
                                    className="h-8 text-sm font-semibold"
                                  />
                                ) : (
                                  <h5 className="text-sm font-semibold break-words">
                                    {weapon.name}
                                  </h5>
                                )}
                                <div className="ml-2 flex shrink-0 items-center gap-1">
                                  {!hideNotes && (
                                    <Popover>
                                      <PopoverTrigger asChild>
                                        <Button
                                          variant={
                                            weapon.notes ? 'secondary' : 'ghost'
                                          }
                                          size="icon-sm-touch"
                                          aria-label={`${t('common.notesFor')} ${weapon.name}`}
                                        >
                                          <InfoIcon className="h-4 w-4" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-64">
                                        <Label className="mb-2 block text-xs">
                                          {t('common.notesFor')} {weapon.name}
                                        </Label>
                                        <Textarea
                                          defaultValue={weapon.notes || ''}
                                          {...(editMode
                                            ? {
                                                onChange: (e) =>
                                                  handleRangedWeaponChange(
                                                    weapon.id,
                                                    'notes',
                                                    e.target.value,
                                                  ),
                                              }
                                            : {
                                                onBlur: (e) =>
                                                  handleRangedWeaponChange(
                                                    weapon.id,
                                                    'notes',
                                                    e.target.value,
                                                  ),
                                              })}
                                          placeholder={t(
                                            'dh2.addNotesPlaceholder',
                                          )}
                                          className="mt-2 min-h-[100px] text-sm"
                                        />
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                  {editMode && (
                                    <Button
                                      variant="ghost"
                                      size="icon-sm-touch"
                                      aria-label={
                                        weapon.name
                                          ? `${t('common.delete')}: ${weapon.name}`
                                          : t('common.delete')
                                      }
                                      onClick={() =>
                                        removeRangedWeapon(weapon.id)
                                      }
                                    >
                                      <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                {editMode ? (
                                  <>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponType')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponType')}
                                        value={weapon.type}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'type',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponRange')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponRange')}
                                        value={weapon.range}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'range',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponPenetration')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponPenetration')}
                                        value={weapon.penetration ?? ''}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'penetration',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponRof')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponRof')}
                                        value={weapon.rof}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'rof',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponDamage')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponDamage')}
                                        value={weapon.damage}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'damage',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>{t('dh2.weaponClip')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponClip')}
                                        type="number"
                                        value={
                                          weapon.clip === 0 ? '' : weapon.clip
                                        }
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'clip',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponClipSize')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponClipSize')}
                                        type="number"
                                        value={
                                          weapon.clipSize === 0
                                            ? ''
                                            : weapon.clipSize
                                        }
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'clipSize',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="col-span-2 space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponReload')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponReload')}
                                        value={weapon.reload}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'reload',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="col-span-2 space-y-1">
                                      {' '}
                                      <Label>
                                        {t('dh2.weaponTraits')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh2.weaponTraits')}
                                        value={weapon.traits}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'traits',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />{' '}
                                    </div>
                                    <div className="space-y-1">
                                      <Label>
                                        {t('dh2.inventoryWeightUnit')}
                                      </Label>
                                      <WeightInput
                                        value={weapon.weight}
                                        onChange={(next) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'weight',
                                            next,
                                          )
                                        }
                                        className="h-7 text-xs"
                                        ariaLabel={t('dh2.inventoryWeightUnit')}
                                      />
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponType')}:
                                      </strong>{' '}
                                      {weapon.type || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponRange')}:
                                      </strong>{' '}
                                      {weapon.range || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponPenetration')}:
                                      </strong>{' '}
                                      {weapon.penetration || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponRof')}:
                                      </strong>{' '}
                                      {weapon.rof || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponDamage')}:
                                      </strong>{' '}
                                      {weapon.damage || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponClip')}:
                                      </strong>{' '}
                                      {weapon.clip} / {weapon.clipSize}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponReload')}:
                                      </strong>{' '}
                                      {weapon.reload || '-'}
                                    </div>
                                    <div className="col-span-2">
                                      <strong className="text-muted-foreground">
                                        {t('dh2.weaponTraits')}:
                                      </strong>{' '}
                                      <span className="break-words">
                                        {weapon.traits || '-'}
                                      </span>
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh2.inventoryWeightUnit')}:
                                      </strong>{' '}
                                      {weapon.weight || '-'}
                                    </div>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center space-x-2 pt-2">
                                <Checkbox
                                  checked={!!weapon.equipped}
                                  aria-label={t('dh2.equipped')}
                                  onCheckedChange={(c) =>
                                    handleRangedWeaponChange(
                                      weapon.id,
                                      'equipped',
                                      !!c,
                                    )
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh2.equipped')}
                                </Label>
                              </div>
                            </div>
                          )}
                        </SortableItem>
                      ))}
                      {equippedRangedWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={RANGED_EQUIPPED_DROP_ZONE}>
                            {t('dh2.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh2.noWeapons')}
                          </EmptyWeaponGroup>
                        ))}
                    </div>
                  </div>
                  <Accordion
                    type="single"
                    collapsible
                    className="w-full"
                    value={
                      openWeaponSlot === 'ranged' ? 'unequipped-ranged' : ''
                    }
                    onValueChange={(value) =>
                      setOpenWeaponSlot(
                        value === 'unequipped-ranged' ? 'ranged' : null,
                      )
                    }
                  >
                    <AccordionItem
                      value="unequipped-ranged"
                      className="border-b-0"
                    >
                      <AccordionPrimitive.Header className="flex w-full">
                        <AccordionPrimitive.Trigger
                          data-testid="unequipped-ranged-trigger"
                          className="flex flex-1 items-center justify-between py-2 text-sm font-medium [&[data-state=open]>svg]:rotate-180"
                        >
                          <span>
                            {t('dh2.notEquipped')} (
                            <span className="text-muted-foreground">
                              {unequippedRangedWeapons.length}
                            </span>
                            )
                          </span>
                          <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200" />
                        </AccordionPrimitive.Trigger>
                      </AccordionPrimitive.Header>
                      <AccordionContent>
                        <div className="space-y-2">
                          {unequippedRangedWeapons.map((weapon) => (
                            <SortableItem
                              key={weapon.id}
                              id={weapon.id}
                              label={weapon.name}
                            >
                              {(handle) => (
                                <div className="bg-background/50 space-y-2 rounded-lg border p-3">
                                  <div className="flex items-start justify-between">
                                    {handle}
                                    {editMode ? (
                                      <Input
                                        aria-label={t('common.name')}
                                        value={weapon.name}
                                        placeholder={t('dh2.newRangedWeapon')}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'name',
                                            e.target.value,
                                          )
                                        }
                                        className="h-8 text-sm font-semibold"
                                      />
                                    ) : (
                                      <h5 className="text-sm font-semibold break-words">
                                        {weapon.name}
                                      </h5>
                                    )}
                                    <div className="ml-2 flex shrink-0 items-center gap-1">
                                      {!hideNotes && (
                                        <Popover>
                                          <PopoverTrigger asChild>
                                            <Button
                                              variant={
                                                weapon.notes
                                                  ? 'secondary'
                                                  : 'ghost'
                                              }
                                              size="icon-sm-touch"
                                              aria-label={`${t('common.notesFor')} ${weapon.name}`}
                                            >
                                              <InfoIcon className="h-4 w-4" />
                                            </Button>
                                          </PopoverTrigger>
                                          <PopoverContent className="w-64">
                                            <Label className="mb-2 block text-xs">
                                              {t('common.notesFor')}{' '}
                                              {weapon.name}
                                            </Label>
                                            <Textarea
                                              defaultValue={weapon.notes || ''}
                                              {...(editMode
                                                ? {
                                                    onChange: (e) =>
                                                      handleRangedWeaponChange(
                                                        weapon.id,
                                                        'notes',
                                                        e.target.value,
                                                      ),
                                                  }
                                                : {
                                                    onBlur: (e) =>
                                                      handleRangedWeaponChange(
                                                        weapon.id,
                                                        'notes',
                                                        e.target.value,
                                                      ),
                                                  })}
                                              placeholder={t(
                                                'dh2.addNotesPlaceholder',
                                              )}
                                              className="mt-2 min-h-[100px] text-sm"
                                            />
                                          </PopoverContent>
                                        </Popover>
                                      )}
                                      {editMode && (
                                        <Button
                                          variant="ghost"
                                          size="icon-sm-touch"
                                          aria-label={
                                            weapon.name
                                              ? `${t('common.delete')}: ${weapon.name}`
                                              : t('common.delete')
                                          }
                                          onClick={() =>
                                            removeRangedWeapon(weapon.id)
                                          }
                                        >
                                          <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                    {editMode ? (
                                      <>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponType')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponType')}
                                            value={weapon.type}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'type',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponRange')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponRange')}
                                            value={weapon.range}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'range',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponPenetration')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t(
                                              'dh2.weaponPenetration',
                                            )}
                                            defaultValue={
                                              weapon.penetration ?? ''
                                            }
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'penetration',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponRof')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponRof')}
                                            value={weapon.rof}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'rof',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponDamage')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponDamage')}
                                            value={weapon.damage}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'damage',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponClip')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponClip')}
                                            type="number"
                                            defaultValue={
                                              weapon.clip === 0
                                                ? ''
                                                : weapon.clip
                                            }
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'clip',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponClipSize')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponClipSize')}
                                            type="number"
                                            defaultValue={
                                              weapon.clipSize === 0
                                                ? ''
                                                : weapon.clipSize
                                            }
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'clipSize',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="col-span-2 space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponReload')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponReload')}
                                            value={weapon.reload}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'reload',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="col-span-2 space-y-1">
                                          {' '}
                                          <Label>
                                            {t('dh2.weaponTraits')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh2.weaponTraits')}
                                            value={weapon.traits}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'traits',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />{' '}
                                        </div>
                                        <div className="space-y-1">
                                          <Label>
                                            {t('dh2.inventoryWeightUnit')}
                                          </Label>
                                          <WeightInput
                                            value={weapon.weight}
                                            onChange={(next) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'weight',
                                                next,
                                              )
                                            }
                                            className="h-7 text-xs"
                                            ariaLabel={t(
                                              'dh2.inventoryWeightUnit',
                                            )}
                                          />
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponType')}:
                                          </strong>{' '}
                                          {weapon.type || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponRange')}:
                                          </strong>{' '}
                                          {weapon.range || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponPenetration')}:
                                          </strong>{' '}
                                          {weapon.penetration || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponRof')}:
                                          </strong>{' '}
                                          {weapon.rof || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponDamage')}:
                                          </strong>{' '}
                                          {weapon.damage || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponClip')}:
                                          </strong>{' '}
                                          {weapon.clip} / {weapon.clipSize}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponReload')}:
                                          </strong>{' '}
                                          {weapon.reload || '-'}
                                        </div>
                                        <div className="col-span-2">
                                          <strong className="text-muted-foreground">
                                            {t('dh2.weaponTraits')}:
                                          </strong>{' '}
                                          <span className="break-words">
                                            {weapon.traits || '-'}
                                          </span>
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh2.inventoryWeightUnit')}:
                                          </strong>{' '}
                                          {weapon.weight || '-'}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2 pt-2">
                                    <Checkbox
                                      checked={!!weapon.equipped}
                                      aria-label={t('dh2.equipped')}
                                      onCheckedChange={(c) =>
                                        handleRangedWeaponChange(
                                          weapon.id,
                                          'equipped',
                                          !!c,
                                        )
                                      }
                                    />
                                    <Label className="text-xs">
                                      {t('dh2.equipped')}
                                    </Label>
                                  </div>
                                </div>
                              )}
                            </SortableItem>
                          ))}
                        </div>
                      </AccordionContent>
                      {unequippedRangedWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={RANGED_UNEQUIPPED_DROP_ZONE}>
                            {t('dh2.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh2.noWeapons')}
                          </EmptyWeaponGroup>
                        ))}
                    </AccordionItem>
                  </Accordion>
                </div>
              </SortableRows>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
      <div
        className={cn(
          isPhoneView &&
            activeCompactSection !== 'inventory-section' &&
            'hidden',
        )}
      >
        <Collapsible
          id="inventory-section"
          open={isInventorySectionOpen}
          onOpenChange={setIsInventorySectionOpen}
          className={cn(
            'overflow-hidden rounded-lg border',
            isPhoneView && 'bg-card',
          )}
        >
          <div className="flex items-center border-b pr-4">
            <h3 className="font-headline flex-1 px-6 py-4 text-lg leading-none font-semibold tracking-tight">
              {t('common.inventory')}
            </h3>
            <IconTrigger
              open={isInventorySectionOpen}
              label={t('dh2.toggleInventory')}
            />
          </div>
          <CollapsibleContent>
            <div className={cn('space-y-8', isCompactView ? 'p-3' : 'p-6')}>
              <div className="bg-card space-y-4 rounded-lg border p-4 shadow-sm">
                <div className="flex items-center justify-between border-b pb-2">
                  <h4 className="text-lg font-semibold">{t('common.items')}</h4>
                </div>
                {editMode ? (
                  <div className="space-y-2">
                    <SortableRows
                      ids={inventoryIds}
                      labelById={inventoryLabels}
                      onReorder={reorderInventory}
                    >
                      {currentInventory.map((item) => (
                        <SortableItem
                          key={item.id}
                          id={item.id}
                          label={item.name}
                          className="grid grid-cols-2 gap-2 rounded border p-2"
                        >
                          {(handle) => (
                            <>
                              <div className="col-span-2 flex items-center gap-2">
                                {handle}
                                <Input
                                  value={item.name}
                                  placeholder={t('dh2.newInventoryItem')}
                                  aria-label={t('common.items')}
                                  onChange={(e) =>
                                    updateInventoryItem(item.id, {
                                      name: e.target.value,
                                    })
                                  }
                                  className="h-8 flex-1 text-sm"
                                />
                              </div>
                              <div className="space-y-1">
                                <span className="text-muted-foreground text-10px block leading-none">
                                  {t('dh2.inventoryQuantityShort')}
                                </span>
                                <Input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={item.quantity ?? ''}
                                  placeholder="1"
                                  aria-label={t('common.quantity')}
                                  onChange={(e) =>
                                    updateInventoryItem(item.id, {
                                      quantity: parseQuantity(e.target.value),
                                    })
                                  }
                                  className="h-8 text-sm"
                                />
                              </div>
                              <div className="space-y-1">
                                <span className="text-muted-foreground text-10px block leading-none">
                                  {t('dh2.inventoryWeightUnit')}
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={item.weight ?? ''}
                                  placeholder="0.0"
                                  aria-label={t('common.weight')}
                                  onChange={(e) =>
                                    updateInventoryItem(item.id, {
                                      weight: parseWeight(e.target.value),
                                    })
                                  }
                                  className="h-8 text-sm"
                                />
                              </div>
                              <div className="col-span-2 flex items-center justify-end gap-1">
                                <Checkbox
                                  checked={readStatus(item) === 'lost'}
                                  aria-label={t('dh2.inventoryLost')}
                                  onCheckedChange={(checked) =>
                                    updateInventoryItem(item.id, {
                                      status: checked ? 'lost' : 'default',
                                    })
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh2.inventoryLost')}
                                </Label>
                                {!hideNotes && (
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <Button
                                        variant={
                                          item.notes ? 'secondary' : 'ghost'
                                        }
                                        size="icon-sm"
                                        className="shrink-0"
                                        aria-label={`${t('common.notesFor')} ${item.name}`}
                                      >
                                        <InfoIcon className="h-4 w-4" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-64">
                                      <Label className="mb-2 block text-xs">
                                        {t('common.notesFor')} {item.name}
                                      </Label>
                                      <Textarea
                                        defaultValue={item.notes || ''}
                                        onBlur={(e) =>
                                          updateInventoryItem(item.id, {
                                            notes: e.target.value,
                                          })
                                        }
                                        placeholder={t(
                                          'dh2.addNotesPlaceholder',
                                        )}
                                        className="mt-2 min-h-[100px] text-sm"
                                      />
                                    </PopoverContent>
                                  </Popover>
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="shrink-0"
                                  aria-label={
                                    item.name
                                      ? `${t('common.delete')}: ${item.name}`
                                      : t('common.delete')
                                  }
                                  onClick={() => removeInventoryItem(item.id)}
                                >
                                  <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                </Button>
                              </div>
                            </>
                          )}
                        </SortableItem>
                      ))}
                    </SortableRows>
                    <div className="flex gap-2 pt-2">
                      <Input
                        placeholder={t('dh2.newInventoryItem')}
                        value={newInventoryItem}
                        onChange={(e) => setNewInventoryItem(e.target.value)}
                      />
                      <Button onClick={addInventoryItem} size="sm">
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_3rem_3.5rem] gap-2 px-1 text-xs md:grid">
                      {/* Ярлык встаёт над названием: в просмотре ручки нет,
                            поэтому слева в строке только чекбокс «потеряно»
                            и его зазор. */}
                      <span className="pl-6">{t('common.items')}</span>
                      <span className="text-right">{t('common.quantity')}</span>
                      <span className="text-right">{t('common.weight')}</span>
                    </div>
                    {currentInventory.length > 0 ? (
                      <SortableRows
                        ids={inventoryIds}
                        labelById={inventoryLabels}
                        onReorder={reorderInventory}
                      >
                        {currentInventory.map((item) => {
                          const lost = readStatus(item) === 'lost';
                          return (
                            <SortableItem
                              key={item.id}
                              id={item.id}
                              label={item.name}
                              className={cn(
                                'hover:bg-muted/50 grid grid-cols-2 items-center gap-x-3 gap-y-0.5 rounded p-1.5 text-sm transition-colors md:grid-cols-[minmax(0,1fr)_3rem_3.5rem] md:gap-2',
                                lost && 'text-muted-foreground',
                              )}
                            >
                              {(handle) => (
                                <>
                                  <div className="col-span-2 flex min-w-0 items-center gap-1.5 md:col-span-1">
                                    {handle}
                                    <Checkbox
                                      checked={lost}
                                      aria-label={t('dh2.inventoryLost')}
                                      title={t('dh2.inventoryLost')}
                                      onCheckedChange={(checked) =>
                                        updateInventoryItem(item.id, {
                                          status: checked ? 'lost' : 'default',
                                        })
                                      }
                                    />
                                    <span
                                      title={item.name}
                                      className={cn(
                                        'min-w-0 flex-1 truncate font-medium',
                                        lost
                                          ? 'text-muted-foreground line-through'
                                          : 'text-foreground',
                                      )}
                                    >
                                      {item.name}
                                    </span>
                                    {!hideNotes && (
                                      <Popover>
                                        <PopoverTrigger asChild>
                                          <Button
                                            variant={
                                              item.notes ? 'secondary' : 'ghost'
                                            }
                                            size="icon-xs"
                                            className="shrink-0"
                                            aria-label={`${t('common.notesFor')} ${item.name}`}
                                          >
                                            <InfoIcon className="h-3.5 w-3.5" />
                                          </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-64">
                                          <Label className="mb-2 block text-xs">
                                            {t('common.notesFor')} {item.name}
                                          </Label>
                                          <Textarea
                                            defaultValue={item.notes || ''}
                                            onBlur={(e) =>
                                              updateInventoryItem(item.id, {
                                                notes: e.target.value,
                                              })
                                            }
                                            placeholder={t(
                                              'dh2.addNotesPlaceholder',
                                            )}
                                            className="mt-2 min-h-[100px] text-sm"
                                          />
                                        </PopoverContent>
                                      </Popover>
                                    )}
                                  </div>
                                  <div className="flex flex-col items-start leading-tight md:items-end">
                                    <span className="text-muted-foreground text-10px md:hidden">
                                      {t('common.quantity')}
                                    </span>
                                    <span>{readQuantity(item)}</span>
                                  </div>
                                  <div className="flex flex-col items-start leading-tight md:items-end">
                                    <span className="text-muted-foreground text-10px md:hidden">
                                      {t('common.weight')}
                                    </span>
                                    <span>
                                      {formatWeight(readWeight(item))}
                                    </span>
                                  </div>
                                </>
                              )}
                            </SortableItem>
                          );
                        })}
                      </SortableRows>
                    ) : (
                      <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-sm italic">
                        {t('dh2.noInventoryItems')}
                      </p>
                    )}
                    {!readOnly && (
                      <div className="mt-4">
                        <Button
                          variant="outline"
                          onClick={addEmptyInventoryItem}
                          size="sm"
                          className="w-full"
                        >
                          <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                        </Button>
                      </div>
                    )}
                  </>
                )}
                <CarrySummary
                  title={t('dh2.carrySection')}
                  values={{
                    total: formatKg(carriedWeightValue),
                    carry: formatKg(carryValues.carry),
                    lift: formatKg(carryValues.lift),
                    push: formatKg(carryValues.push),
                  }}
                  breakdown={carryBreakdown}
                  carryLimit={carryValues.carry}
                  formatWeight={formatKg}
                  labels={{
                    total: t('dh2.totalCarriedWeight'),
                    carry: t('dh2.carryWeight'),
                    lift: t('dh2.liftWeight'),
                    push: t('dh2.pushWeight'),
                    armor: t('dh2.carryArmor'),
                    weapons: t('dh2.carryWeapons'),
                    inventory: t('dh2.carryInventory'),
                    free: t('dh2.carryFree'),
                    overload: t('dh2.carryOver'),
                    encumbered: t('dh2.encumbered'),
                    capped: t('dh2.carryCapped'),
                    notes: t('dh2.carryNotes'),
                    notesHint: t('dh2.carryNotesHint'),
                    unit: t('dh2.carryUnit'),
                    how: t('dh2.carryHow'),
                    sb: t('dh2.carrySb'),
                    tb: t('dh2.carryTb'),
                    howWeight: t('dh2.carryHowWeight'),
                    bar: t('dh2.carryBarLabel', {
                      armor: formatKg(carryBreakdown.armor),
                      weapons: formatKg(carryBreakdown.weapons),
                      inventory: formatKg(carryBreakdown.inventory),
                      carry: formatKg(carryValues.carry),
                    }),
                    howLimits: t('dh2.carryHowLimits'),
                    howSb: t('dh2.carryHowSb'),
                    howTb: t('dh2.carryHowTb'),
                    howSbExample: t('dh2.carryHowSbExample', {
                      value: strengthTotal,
                      bonus: strengthBonus,
                    }),
                    howTbExample: t('dh2.carryHowTbExample', {
                      value: toughnessTotal,
                      bonus: toughnessBonus,
                    }),
                    howFormula: t('dh2.carryHowFormula', {
                      sb: strengthBonus,
                      tb: toughnessBonus,
                      sum: strengthBonus + toughnessBonus,
                      carry: formatKg(carryValues.carry),
                      lift: formatKg(carryValues.lift),
                      push: formatKg(carryValues.push),
                    }),
                    howOverload: t('dh2.carryHowOverload'),
                    howRounding: t('dh2.carryHowRounding'),
                  }}
                  encumbered={carryEncumbered}
                  capped={carryValues.capped}
                  notes={draft.carry.notes ?? ''}
                  notesEditing={editMode}
                  onNotesBlur={(value) => {
                    if (readOnly) return;
                    setDraft((prev) => ({
                      ...prev,
                      carry: { ...prev.carry, notes: value },
                    }));
                  }}
                />
                <CustomResourceCounter
                  character={character}
                  isCompactView={isCompactView}
                />
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </>
  );
}
