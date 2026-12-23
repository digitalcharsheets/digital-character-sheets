// src/games/dh1/sections/equipment-inventory-section.tsx
'use client';

import * as React from 'react';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import {
  ChevronDown,
  Coins,
  Info as InfoIcon,
  Plus,
  Trash2,
} from 'lucide-react';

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
import {
  equipmentPrice,
  inventoryTotals,
  readPrice,
  readQuantity,
  readStatus,
  readWeight,
} from '../inventory';
import { IconTrigger, PhoneSectionToggle } from '../kit';
import {
  ArmorPiece,
  BodyPart,
  MeleeWeapon,
  RangedWeapon,
  type DarkHeresyEquipment,
  type DH1Character,
  type InventoryItem,
} from '../types';
import { clampThrones, collectMonthlyIncome } from '../wealth';
import { parseWeightKg } from '../weight';
import { CarrySummary } from './carry-summary';
import { CustomResourceCounter } from './custom-resource-counter';

const defaultEquipment: DarkHeresyEquipment = {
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

/** Стабильные пустые значения для нормализованного `source` черновика. */
const NO_INVENTORY: InventoryItem[] = [];
const NO_CARRY: NonNullable<DH1Character['carry']> = {};
const DEFAULT_WEALTH: NonNullable<DH1Character['wealth']> = {
  throneGelt: 0,
  monthlyIncome: 0,
  notes: '',
};

/**
 * Один черновик на всю секцию: оборудование, богатство, инвентарь и заметка
 * о грузе. Поля разные, но правятся в одной секции и уходят одним патчем;
 * иначе последовательные сохранения из устаревшего снимка затирали бы друг
 * друга.
 */
type EquipmentSectionDraft = {
  equipment: DarkHeresyEquipment;
  wealth: NonNullable<DH1Character['wealth']>;
  inventory: InventoryItem[];
  carry: NonNullable<DH1Character['carry']>;
};

/** Одинаковые ли элементы по ссылкам — признак того, что патч ничего не меняет. */
function sameRefs<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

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

function parsePrice(value: string): number | undefined {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, parsed);
}

/** Вес — один знак после запятой, если он не целый; цена — целые троны. */
function formatWeight(value: number | undefined): string {
  if (value === undefined) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatPrice(value: number | undefined): string {
  if (value === undefined) return '—';
  return String(Math.round(value));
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

interface EquipmentInventorySectionProps {
  character: DH1Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
}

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

  const source = React.useMemo<EquipmentSectionDraft>(() => {
    const stored = character.equipment;
    return {
      equipment: stored
        ? {
            armor: stored.armor ?? defaultEquipment.armor,
            weapons: {
              melee: stored.weapons?.melee ?? [],
              ranged: stored.weapons?.ranged ?? [],
            },
          }
        : defaultEquipment,
      wealth: character.wealth ?? DEFAULT_WEALTH,
      inventory: character.inventory ?? NO_INVENTORY,
      carry: character.carry ?? NO_CARRY,
    };
  }, [
    character.equipment,
    character.wealth,
    character.inventory,
    character.carry,
  ]);

  const draft = useSectionDraft<EquipmentSectionDraft>({
    source,
    syncKey: character.id,
    save: (value) => {
      // Пустые строки оружия и предметов — нетронутые Add: в файл они не
      // уходят. Если после фильтра всё совпало с серверным снимком, патч не
      // отправляем и считаем сохранение успешным.
      const equipment: DarkHeresyEquipment = {
        armor: value.equipment.armor,
        weapons: {
          melee: value.equipment.weapons.melee.filter(
            (weapon) => weapon.name.trim() !== '',
          ),
          ranged: value.equipment.weapons.ranged.filter(
            (weapon) => weapon.name.trim() !== '',
          ),
        },
      };
      const inventory = value.inventory.filter(
        (item) => item.name.trim() !== '',
      );
      const equipmentChanged =
        equipment.armor !== source.equipment.armor ||
        !sameRefs(equipment.weapons.melee, source.equipment.weapons.melee) ||
        !sameRefs(equipment.weapons.ranged, source.equipment.weapons.ranged);
      const wealthChanged = value.wealth !== source.wealth;
      const inventoryChanged = !sameRefs(inventory, source.inventory);
      const carryChanged = value.carry !== source.carry;
      if (
        !equipmentChanged &&
        !wealthChanged &&
        !inventoryChanged &&
        !carryChanged
      ) {
        return;
      }
      // Пишем только изменившиеся поля: иначе правка инвентаря отправляла бы
      // устаревший снимок оборудования и затирала чужие изменения.
      const patch: Partial<DH1Character> = {};
      if (equipmentChanged) patch.equipment = equipment;
      if (wealthChanged) patch.wealth = value.wealth;
      if (inventoryChanged) patch.inventory = inventory;
      if (carryChanged) patch.carry = value.carry;
      updateCharacter(character.id, patch);
    },
  });

  /**
   * Просмотр: быстрое действие уходит на сервер сразу (через flush, чтобы не
   * ждать паузы автосохранения). Правка: копится в черновике.
   */
  const commit = (
    updater: (prev: EquipmentSectionDraft) => EquipmentSectionDraft,
  ) => {
    draft.setDraft(updater);
    if (!editMode) draft.flush();
  };

  /** Любая правка оборудования идёт через общий черновик секции. */
  const updateEquipment = (
    updater: (prev: DarkHeresyEquipment) => DarkHeresyEquipment,
  ) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, equipment: updater(prev.equipment) }));
  };

  /** Общая часть: видимый список оружия -> сгруппированный массив. */
  const applyWeaponMove = (
    kind: 'melee' | 'ranged',
    next: ReturnType<typeof reorderWeaponGroup>,
  ) => {
    if (!next) return;
    updateEquipment((prev) => ({
      ...prev,
      weapons: { ...prev.weapons, [kind]: next },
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
   * Порядок предметов меняется только в правке: он копится в общем черновике
   * секции и уходит автосохранением.
   */
  const reorderInventory = (from: number, to: number) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      inventory: moveItem(prev.inventory, from, to),
    }));
  };

  const handleArmorChange = (
    part: BodyPart,
    field: keyof ArmorPiece,
    value: string,
  ) => {
    updateEquipment((prev) => {
      const newArmor = { ...prev.armor };
      const currentPiece = newArmor[part]
        ? { ...newArmor[part]! }
        : { ap: 0, type: '', mods: '', quality: '' };
      if (field === 'ap') currentPiece.ap = parseInt(value, 10) || 0;
      else if (field === 'price')
        currentPiece.price = Math.max(0, parseInt(value, 10) || 0);
      else Object.assign(currentPiece, { [field]: value });
      newArmor[part] = currentPiece;
      return { ...prev, armor: newArmor };
    });
  };

  const handleMeleeWeaponChange = (
    weaponId: string,
    field: keyof Omit<MeleeWeapon, 'id'>,
    value: string | boolean,
  ) => {
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        melee: (prev.weapons.melee ?? []).map((w) =>
          w.id === weaponId
            ? {
                ...w,
                [field]:
                  field === 'price'
                    ? Math.max(0, parseInt(value as string, 10) || 0)
                    : value,
              }
            : w,
        ),
      },
    }));
  };

  /** Заметка к оружию: в правке — в черновик (blur досылает), в просмотре — сразу. */
  const setMeleeNotes = (weaponId: string, notes: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      equipment: {
        ...prev.equipment,
        weapons: {
          ...prev.equipment.weapons,
          melee: prev.equipment.weapons.melee.map((w) =>
            w.id === weaponId ? { ...w, notes } : w,
          ),
        },
      },
    }));
  };

  const setRangedNotes = (weaponId: string, notes: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      equipment: {
        ...prev.equipment,
        weapons: {
          ...prev.equipment.weapons,
          ranged: prev.equipment.weapons.ranged.map((w) =>
            w.id === weaponId ? { ...w, notes } : w,
          ),
        },
      },
    }));
  };

  const setMeleeEquipped = (weaponId: string, equipped: boolean) => {
    if (readOnly) return;
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        melee: prev.weapons.melee.map((w) =>
          w.id === weaponId ? { ...w, equipped } : w,
        ),
      },
    }));
  };

  const setRangedEquipped = (weaponId: string, equipped: boolean) => {
    if (readOnly) return;
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        ranged: prev.weapons.ranged.map((w) =>
          w.id === weaponId ? { ...w, equipped } : w,
        ),
      },
    }));
  };

  /**
   * Add оружия: в просмотре кнопка включает правку и кладёт в черновик
   * пустую строку (пустое имя не уйдёт в файл, пока его не заполнят).
   */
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
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        melee: [...prev.weapons.melee, newWeapon],
      },
    }));
    // Пустую строку save отфильтрует и сразу очистит dirty; reset уберёт её
    // при выходе, поэтому быстрый «Готово» не поднимет диалог.
    draft.flush();
    setOpenWeaponSlot('melee');
  };
  const removeMeleeWeapon = (weaponId: string) => {
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        melee: prev.weapons.melee.filter((w) => w.id !== weaponId),
      },
    }));
  };

  const handleRangedWeaponChange = (
    weaponId: string,
    field: keyof Omit<RangedWeapon, 'id'>,
    value: string | number | boolean,
  ) => {
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        ranged: (prev.weapons.ranged ?? []).map((w) => {
          if (w.id === weaponId) {
            const updated = { ...w };
            if (field === 'clip' || field === 'clipSize' || field === 'price')
              Object.assign(updated, {
                [field]: Math.max(0, parseInt(value as string, 10) || 0),
              });
            else Object.assign(updated, { [field]: value });
            return updated;
          }
          return w;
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
      rof: '',
      damage: '',
      clip: 0,
      clipSize: 0,
      reload: '',
      traits: '',
      notes: '',
      equipped: false,
    };
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        ranged: [...prev.weapons.ranged, newWeapon],
      },
    }));
    draft.flush();
    setOpenWeaponSlot('ranged');
  };
  const removeRangedWeapon = (weaponId: string) => {
    updateEquipment((prev) => ({
      ...prev,
      weapons: {
        ...prev.weapons,
        ranged: prev.weapons.ranged.filter((w) => w.id !== weaponId),
      },
    }));
  };

  const updateInventoryItem = (id: string, patch: Partial<InventoryItem>) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      inventory: prev.inventory.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const removeInventoryItem = (id: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      inventory: prev.inventory.filter((item) => item.id !== id),
    }));
  };

  /** Форма добавления в правке: пишет в черновик, пустое имя игнорирует. */
  const addInventoryItem = () => {
    if (newInventoryItem.trim() !== '') {
      const item: InventoryItem = {
        id: `new-inv-${Date.now()}`,
        name: newInventoryItem.trim(),
        status: 'default',
        notes: '',
        quantity: 1,
      };
      commit((prev) => ({ ...prev, inventory: [...prev.inventory, item] }));
      setNewInventoryItem('');
    }
  };

  /** Add в просмотре: включает правку и кладёт в черновик пустую строку. */
  const addEmptyInventoryItem = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    commit((prev) => ({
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
    // Пустая строка не копит dirty: save её отфильтрует, reset уберёт.
    draft.flush();
  };

  const setWealthField = (
    field: 'throneGelt' | 'monthlyIncome',
    raw: string,
  ) => {
    draft.setDraft((prev) => ({
      ...prev,
      wealth: { ...prev.wealth, [field]: clampThrones(raw) },
    }));
  };

  const setWealthNotes = (notes: string) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, wealth: { ...prev.wealth, notes } }));
  };

  /** Получить жалование — быстрое действие: в просмотре сразу, в правке в черновик. */
  const collectSalary = () => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      wealth: collectMonthlyIncome(prev.wealth),
    }));
  };

  const setCarryNotes = (notes: string) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, carry: { ...prev.carry, notes } }));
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
    Head: t('dh1.armorHead'),
    'Right arm': t('dh1.armorRightArm'),
    'Left arm': t('dh1.armorLeftArm'),
    Body: t('dh1.armorBody'),
    'Right leg': t('dh1.armorRightLeg'),
    'Left leg': t('dh1.armorLeftLeg'),
  };

  const ARMOR_TYPE_OPTIONS = ARMOR_TYPES.map((type) => ({
    value: type,
    label: t(`dh1.armorType${type}`),
  }));
  // Helper to translate armor type for display
  const displayArmorType = (type: string | undefined | null) => {
    const normalized = normalizeArmorType(type);
    if (!normalized) return '-';
    const translationKey = `dh1.armorType${normalized}`;
    const translated = t(translationKey);
    return translated === translationKey ? normalized : translated;
  };

  // Helper to translate armor quality for display
  const displayQuality = (quality: string | undefined | null) => {
    if (!quality || quality === 'none') return '-';
    const translationKey = `dh1.armorQuality${quality.replace('-', '')}`;
    const translated = t(translationKey);
    return translated === translationKey ? quality : translated;
  };
  // Radix Select не принимает пустой value: элемент с value='' не выбирается
  // и роняет Select. Поэтому «нет значения» — это явный 'none'.
  const ARMOR_QUALITY_OPTIONS = [
    { value: 'none', label: t('dh1.armorQualityNone') },
    { value: 'Poor', label: t('dh1.armorQualityPoor') },
    { value: 'Cheap', label: t('dh1.armorQualityCheap') },
    { value: 'Common', label: t('dh1.armorQualityCommon') },
    { value: 'Good', label: t('dh1.armorQualityGood') },
    { value: 'Best', label: t('dh1.armorQualityBest') },
    { value: 'Master-Crafted', label: t('dh1.armorQualityMasterCrafted') },
  ];

  // Всё отображение и производные (вес, цена) считаются от черновика секции:
  // так правка и быстрые действия видны сразу, а сохранение уходит одним
  // патчем из актуального снимка.
  const currentEquipment = draft.draft.equipment;
  const currentInventory = draft.draft.inventory;
  const currentWealth = draft.draft.wealth;
  const inventoryIds = currentInventory.map((item) => item.id);
  const inventoryLabels = Object.fromEntries(
    currentInventory.map((item) => [item.id, item.name]),
  );
  const inventoryTotal = inventoryTotals(currentInventory);
  const totalPrice = inventoryTotal.price + equipmentPrice(currentEquipment);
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
  // Видимый порядок для перетаскивания в правке: снаряжённые, затем
  // раскрытые «не экипировано». Свёрнутая группа не даёт строк-целей, но
  // пустая группа в правке всё равно принимает бросок через dashed-зону.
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
    [MELEE_EQUIPPED_DROP_ZONE]: t('dh1.equipped'),
    [MELEE_UNEQUIPPED_DROP_ZONE]: t('dh1.notEquipped'),
    [RANGED_EQUIPPED_DROP_ZONE]: t('dh1.equipped'),
    [RANGED_UNEQUIPPED_DROP_ZONE]: t('dh1.notEquipped'),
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
              {t('dh1.equipment')}
            </h3>
            <IconTrigger
              open={isEquipmentSectionOpen}
              label={t('dh1.toggleEquipment')}
            />
          </div>
          <CollapsibleContent>
            <div className={cn('space-y-6', isCompactView ? 'p-3' : 'p-6')}>
              <div>
                <Collapsible
                  open={!isPhoneView || isArmorExpanded}
                  onOpenChange={setIsArmorExpanded}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <PhoneSectionToggle
                      open={isArmorExpanded}
                      label={t('dh1.armor')}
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
                                    <Label>{t('dh1.armorAp')}</Label>
                                    <Input
                                      aria-label={`${translatedName}: ${t('dh1.armorAp')}`}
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
                                    <Label>{t('dh1.armorType')}</Label>
                                    <Select
                                      value={normalizeArmorType(
                                        armorPiece?.type,
                                      )}
                                      onValueChange={(value) =>
                                        handleArmorChange(part, 'type', value)
                                      }
                                    >
                                      <SelectTrigger
                                        aria-label={`${translatedName}: ${t('dh1.armorType')}`}
                                        className="h-7 text-xs"
                                      >
                                        <SelectValue
                                          placeholder={t('dh1.armorType')}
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
                                    <Label>{t('dh1.armorMods')}</Label>
                                    <Input
                                      aria-label={`${translatedName}: ${t('dh1.armorMods')}`}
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
                                    <Label>{t('dh1.armorQuality')}</Label>
                                    <Select
                                      value={armorPiece?.quality ?? 'none'}
                                      onValueChange={(value) =>
                                        handleArmorChange(
                                          part,
                                          'quality',
                                          value,
                                        )
                                      }
                                    >
                                      <SelectTrigger
                                        aria-label={`${translatedName}: ${t('dh1.armorQuality')}`}
                                        className="h-7 text-xs"
                                      >
                                        <SelectValue
                                          placeholder={t('dh1.armorQuality')}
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
                                      {t('dh1.inventoryWeightUnit')}
                                    </Label>
                                    <WeightInput
                                      value={armorPiece?.weight}
                                      onChange={(next) =>
                                        handleArmorChange(part, 'weight', next)
                                      }
                                      className="h-7 text-xs"
                                      ariaLabel={t('dh1.inventoryWeightUnit')}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label>{t('dh1.inventoryPrice')}</Label>
                                    <Input
                                      aria-label={`${translatedName}: ${t('dh1.inventoryPrice')}`}
                                      type="number"
                                      min={0}
                                      className="h-7 text-xs"
                                      value={armorPiece?.price ?? ''}
                                      onChange={(e) =>
                                        handleArmorChange(
                                          part,
                                          'price',
                                          e.target.value,
                                        )
                                      }
                                    />
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh1.armorAp')}:
                                    </strong>{' '}
                                    {armorPiece?.ap ?? '-'}
                                  </div>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh1.armorType')}:
                                    </strong>{' '}
                                    {displayArmorType(armorPiece?.type)}
                                  </div>
                                  <div className="col-span-2">
                                    <strong className="text-muted-foreground">
                                      {t('dh1.armorMods')}:
                                    </strong>{' '}
                                    {armorPiece?.mods ?? '-'}
                                  </div>
                                  <div className="col-span-2">
                                    <strong className="text-muted-foreground">
                                      {t('dh1.armorQuality')}:
                                    </strong>{' '}
                                    {displayQuality(armorPiece?.quality)}
                                  </div>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh1.inventoryWeightUnit')}:
                                    </strong>{' '}
                                    {armorPiece?.weight || '-'}
                                  </div>
                                  <div>
                                    <strong className="text-muted-foreground">
                                      {t('dh1.inventoryPrice')}:
                                    </strong>{' '}
                                    {armorPiece?.price ?? '-'}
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
                        {t('dh1.meleeWeapons')}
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
                        {t('dh1.meleeWeapons')}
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
                                    placeholder={t('dh1.newMeleeWeapon')}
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
                                          onBlur={(e) =>
                                            setMeleeNotes(
                                              weapon.id,
                                              e.target.value,
                                            )
                                          }
                                          placeholder={t(
                                            'dh1.addNotesPlaceholder',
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
                                      <Label>{t('dh1.weaponType')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponType')}
                                        defaultValue={weapon.type}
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
                                      <Label>{t('dh1.weaponRange')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponRange')}
                                        defaultValue={weapon.range}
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
                                        {t('dh1.weaponDamage')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponDamage')}
                                        defaultValue={weapon.damage}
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
                                        {t('dh1.weaponPenetration')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponPenetration')}
                                        defaultValue={weapon.penetration}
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
                                        {t('dh1.weaponTraits')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponTraits')}
                                        defaultValue={weapon.traits}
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
                                        {t('dh1.inventoryWeightUnit')}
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
                                        ariaLabel={t('dh1.inventoryWeightUnit')}
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <Label>{t('dh1.inventoryPrice')}</Label>
                                      <Input
                                        aria-label={t('dh1.inventoryPrice')}
                                        type="number"
                                        min={0}
                                        defaultValue={weapon.price ?? ''}
                                        onChange={(e) =>
                                          handleMeleeWeaponChange(
                                            weapon.id,
                                            'price',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponType')}:
                                      </strong>{' '}
                                      {weapon.type || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponRange')}:
                                      </strong>{' '}
                                      {weapon.range || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponDamage')}:
                                      </strong>{' '}
                                      {weapon.damage || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponPenetration')}:
                                      </strong>{' '}
                                      {weapon.penetration || '-'}
                                    </div>
                                    <div className="col-span-2">
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponTraits')}:
                                      </strong>{' '}
                                      <span className="break-words">
                                        {weapon.traits || '-'}
                                      </span>
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.inventoryWeightUnit')}:
                                      </strong>{' '}
                                      {weapon.weight || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.inventoryPrice')}:
                                      </strong>{' '}
                                      {weapon.price ?? '-'}
                                    </div>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center space-x-2 pt-2">
                                <Checkbox
                                  checked={!!weapon.equipped}
                                  aria-label={t('dh1.equipped')}
                                  disabled={readOnly}
                                  onCheckedChange={(c) =>
                                    setMeleeEquipped(weapon.id, !!c)
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh1.equipped')}
                                </Label>
                              </div>
                            </div>
                          )}
                        </SortableItem>
                      ))}
                      {equippedMeleeWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={MELEE_EQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh1.noWeapons')}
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
                            {t('dh1.notEquipped')} (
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
                                        placeholder={t('dh1.newMeleeWeapon')}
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
                                              onBlur={(e) =>
                                                setMeleeNotes(
                                                  weapon.id,
                                                  e.target.value,
                                                )
                                              }
                                              placeholder={t(
                                                'dh1.addNotesPlaceholder',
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
                                            {t('dh1.weaponType')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponType')}
                                            defaultValue={weapon.type}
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
                                            {t('dh1.weaponRange')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponRange')}
                                            defaultValue={weapon.range}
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
                                            {t('dh1.weaponDamage')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponDamage')}
                                            defaultValue={weapon.damage}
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
                                            {t('dh1.weaponPenetration')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t(
                                              'dh1.weaponPenetration',
                                            )}
                                            defaultValue={weapon.penetration}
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
                                            {t('dh1.weaponTraits')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponTraits')}
                                            defaultValue={weapon.traits}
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
                                            {t('dh1.inventoryWeightUnit')}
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
                                              'dh1.inventoryWeightUnit',
                                            )}
                                          />
                                        </div>
                                        <div className="space-y-1">
                                          <Label>
                                            {t('dh1.inventoryPrice')}
                                          </Label>
                                          <Input
                                            aria-label={t('dh1.inventoryPrice')}
                                            type="number"
                                            min={0}
                                            defaultValue={weapon.price ?? ''}
                                            onChange={(e) =>
                                              handleMeleeWeaponChange(
                                                weapon.id,
                                                'price',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponType')}:
                                          </strong>{' '}
                                          {weapon.type || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponRange')}:
                                          </strong>{' '}
                                          {weapon.range || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponDamage')}:
                                          </strong>{' '}
                                          {weapon.damage || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponPenetration')}:
                                          </strong>{' '}
                                          {weapon.penetration || '-'}
                                        </div>
                                        <div className="col-span-2">
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponTraits')}:
                                          </strong>{' '}
                                          <span className="break-words">
                                            {weapon.traits || '-'}
                                          </span>
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.inventoryWeightUnit')}:
                                          </strong>{' '}
                                          {weapon.weight || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.inventoryPrice')}:
                                          </strong>{' '}
                                          {weapon.price ?? '-'}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2 pt-2">
                                    <Checkbox
                                      checked={!!weapon.equipped}
                                      aria-label={t('dh1.equipped')}
                                      disabled={readOnly}
                                      onCheckedChange={(c) =>
                                        setMeleeEquipped(weapon.id, !!c)
                                      }
                                    />
                                    <Label className="text-xs">
                                      {t('dh1.equipped')}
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
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh1.noWeapons')}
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
                        {t('dh1.rangedWeapons')}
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
                        {t('dh1.rangedWeapons')}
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
                                    placeholder={t('dh1.newRangedWeapon')}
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
                                          onBlur={(e) =>
                                            setRangedNotes(
                                              weapon.id,
                                              e.target.value,
                                            )
                                          }
                                          placeholder={t(
                                            'dh1.addNotesPlaceholder',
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
                                      <Label>{t('dh1.weaponType')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponType')}
                                        defaultValue={weapon.type}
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
                                      <Label>{t('dh1.weaponRange')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponRange')}
                                        defaultValue={weapon.range}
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
                                      <Label>{t('dh1.weaponRof')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponRof')}
                                        defaultValue={weapon.rof}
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
                                        {t('dh1.weaponDamage')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponDamage')}
                                        defaultValue={weapon.damage}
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
                                        {t('dh1.weaponPenetration')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponPenetration')}
                                        defaultValue={weapon.penetration ?? ''}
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
                                      <Label>{t('dh1.weaponClip')}</Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponClip')}
                                        type="number"
                                        defaultValue={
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
                                        {t('dh1.weaponClipSize')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponClipSize')}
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
                                        {t('dh1.weaponReload')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponReload')}
                                        defaultValue={weapon.reload}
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
                                        {t('dh1.weaponTraits')}
                                      </Label>{' '}
                                      <Input
                                        aria-label={t('dh1.weaponTraits')}
                                        defaultValue={weapon.traits}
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
                                        {t('dh1.inventoryWeightUnit')}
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
                                        ariaLabel={t('dh1.inventoryWeightUnit')}
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <Label>{t('dh1.inventoryPrice')}</Label>
                                      <Input
                                        aria-label={t('dh1.inventoryPrice')}
                                        type="number"
                                        min={0}
                                        defaultValue={weapon.price ?? ''}
                                        onChange={(e) =>
                                          handleRangedWeaponChange(
                                            weapon.id,
                                            'price',
                                            e.target.value,
                                          )
                                        }
                                        className="h-7 text-xs"
                                      />
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponType')}:
                                      </strong>{' '}
                                      {weapon.type || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponRange')}:
                                      </strong>{' '}
                                      {weapon.range || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponRof')}:
                                      </strong>{' '}
                                      {weapon.rof || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponDamage')}:
                                      </strong>{' '}
                                      {weapon.damage || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponPenetration')}:
                                      </strong>{' '}
                                      {weapon.penetration || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponClip')}:
                                      </strong>{' '}
                                      {weapon.clip} / {weapon.clipSize}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponReload')}:
                                      </strong>{' '}
                                      {weapon.reload || '-'}
                                    </div>
                                    <div className="col-span-2">
                                      <strong className="text-muted-foreground">
                                        {t('dh1.weaponTraits')}:
                                      </strong>{' '}
                                      <span className="break-words">
                                        {weapon.traits || '-'}
                                      </span>
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.inventoryWeightUnit')}:
                                      </strong>{' '}
                                      {weapon.weight || '-'}
                                    </div>
                                    <div>
                                      <strong className="text-muted-foreground">
                                        {t('dh1.inventoryPrice')}:
                                      </strong>{' '}
                                      {weapon.price ?? '-'}
                                    </div>
                                  </>
                                )}
                              </div>
                              <div className="flex items-center space-x-2 pt-2">
                                <Checkbox
                                  checked={!!weapon.equipped}
                                  aria-label={t('dh1.equipped')}
                                  disabled={readOnly}
                                  onCheckedChange={(c) =>
                                    setRangedEquipped(weapon.id, !!c)
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh1.equipped')}
                                </Label>
                              </div>
                            </div>
                          )}
                        </SortableItem>
                      ))}
                      {equippedRangedWeapons.length === 0 &&
                        (showWeaponDropZones ? (
                          <SortableDropZone id={RANGED_EQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh1.noWeapons')}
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
                            {t('dh1.notEquipped')} (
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
                                        placeholder={t('dh1.newRangedWeapon')}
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
                                              onBlur={(e) =>
                                                setRangedNotes(
                                                  weapon.id,
                                                  e.target.value,
                                                )
                                              }
                                              placeholder={t(
                                                'dh1.addNotesPlaceholder',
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
                                            {t('dh1.weaponType')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponType')}
                                            defaultValue={weapon.type}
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
                                            {t('dh1.weaponRange')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponRange')}
                                            defaultValue={weapon.range}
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
                                            {t('dh1.weaponRof')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponRof')}
                                            defaultValue={weapon.rof}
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
                                            {t('dh1.weaponDamage')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponDamage')}
                                            defaultValue={weapon.damage}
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
                                            {t('dh1.weaponPenetration')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t(
                                              'dh1.weaponPenetration',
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
                                            {t('dh1.weaponClip')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponClip')}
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
                                            {t('dh1.weaponClipSize')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponClipSize')}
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
                                            {t('dh1.weaponReload')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponReload')}
                                            defaultValue={weapon.reload}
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
                                            {t('dh1.weaponTraits')}
                                          </Label>{' '}
                                          <Input
                                            aria-label={t('dh1.weaponTraits')}
                                            defaultValue={weapon.traits}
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
                                            {t('dh1.inventoryWeightUnit')}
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
                                              'dh1.inventoryWeightUnit',
                                            )}
                                          />
                                        </div>
                                        <div className="space-y-1">
                                          <Label>
                                            {t('dh1.inventoryPrice')}
                                          </Label>
                                          <Input
                                            aria-label={t('dh1.inventoryPrice')}
                                            type="number"
                                            min={0}
                                            defaultValue={weapon.price ?? ''}
                                            onChange={(e) =>
                                              handleRangedWeaponChange(
                                                weapon.id,
                                                'price',
                                                e.target.value,
                                              )
                                            }
                                            className="h-7 text-xs"
                                          />
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponType')}:
                                          </strong>{' '}
                                          {weapon.type || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponRange')}:
                                          </strong>{' '}
                                          {weapon.range || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponRof')}:
                                          </strong>{' '}
                                          {weapon.rof || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponDamage')}:
                                          </strong>{' '}
                                          {weapon.damage || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponPenetration')}:
                                          </strong>{' '}
                                          {weapon.penetration || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponClip')}:
                                          </strong>{' '}
                                          {weapon.clip} / {weapon.clipSize}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponReload')}:
                                          </strong>{' '}
                                          {weapon.reload || '-'}
                                        </div>
                                        <div className="col-span-2">
                                          <strong className="text-muted-foreground">
                                            {t('dh1.weaponTraits')}:
                                          </strong>{' '}
                                          <span className="break-words">
                                            {weapon.traits || '-'}
                                          </span>
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.inventoryWeightUnit')}:
                                          </strong>{' '}
                                          {weapon.weight || '-'}
                                        </div>
                                        <div>
                                          <strong className="text-muted-foreground">
                                            {t('dh1.inventoryPrice')}:
                                          </strong>{' '}
                                          {weapon.price ?? '-'}
                                        </div>
                                      </>
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-2 pt-2">
                                    <Checkbox
                                      checked={!!weapon.equipped}
                                      aria-label={t('dh1.equipped')}
                                      disabled={readOnly}
                                      onCheckedChange={(c) =>
                                        setRangedEquipped(weapon.id, !!c)
                                      }
                                    />
                                    <Label className="text-xs">
                                      {t('dh1.equipped')}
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
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        ) : (
                          <EmptyWeaponGroup>
                            {t('dh1.noWeapons')}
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
              label={t('dh1.toggleInventory')}
            />
          </div>
          <CollapsibleContent>
            <div className={cn('space-y-8', isCompactView ? 'p-3' : 'p-6')}>
              <div className="bg-card rounded-lg border p-4 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h4 className="text-primary text-lg font-semibold">
                      {t('dh1.wealth')}
                    </h4>
                    {!hideNotes && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={
                              currentWealth.notes ? 'secondary' : 'ghost'
                            }
                            size="icon-xs"
                            className="shrink-0"
                            aria-label={`${t('common.notesFor')} ${t('dh1.wealthNotes')}`}
                          >
                            <InfoIcon className="h-4 w-4" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64">
                          <Label className="mb-2 block text-xs">
                            {t('dh1.wealthNotes')}
                          </Label>
                          <Textarea
                            defaultValue={currentWealth.notes || ''}
                            onBlur={(e) => setWealthNotes(e.target.value)}
                            placeholder={t('dh1.wealthNotesPlaceholder')}
                            className="min-h-[100px] text-sm"
                          />
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </div>
                {editMode ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1">
                      <Label>{t('dh1.throneGelt')}</Label>
                      <Input
                        aria-label={t('dh1.throneGelt')}
                        type="number"
                        value={
                          currentWealth.throneGelt === 0
                            ? ''
                            : currentWealth.throneGelt
                        }
                        min={0}
                        max={1_000_000_000}
                        step={1}
                        onChange={(e) =>
                          setWealthField('throneGelt', e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{t('dh1.monthlyIncome')}</Label>
                      <Input
                        aria-label={t('dh1.monthlyIncome')}
                        type="number"
                        value={
                          currentWealth.monthlyIncome === 0
                            ? ''
                            : currentWealth.monthlyIncome
                        }
                        min={0}
                        max={1_000_000_000}
                        step={1}
                        onChange={(e) =>
                          setWealthField('monthlyIncome', e.target.value)
                        }
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 text-sm font-medium md:grid-cols-2">
                    <div className="bg-background flex items-center justify-between rounded border p-2">
                      <span>{t('dh1.throneGelt')}:</span>{' '}
                      <span className="text-primary font-bold">
                        {currentWealth.throneGelt ?? 0}
                      </span>
                    </div>
                    <div className="bg-background flex items-center justify-between rounded border p-2">
                      <span>{t('dh1.monthlyIncome')}:</span>{' '}
                      <span className="text-primary font-bold">
                        {currentWealth.monthlyIncome ?? 0}
                      </span>
                    </div>
                  </div>
                )}
                {!readOnly && (currentWealth.monthlyIncome ?? 0) > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    data-testid="dh1-collect-salary"
                    title={t('dh1.collectSalaryHint')}
                    onClick={collectSalary}
                  >
                    <Coins className="mr-2 h-4 w-4" />
                    {t('dh1.collectSalary')}
                  </Button>
                )}
              </div>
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
                          className="grid grid-cols-3 gap-2 rounded border p-2"
                        >
                          {(handle) => (
                            <>
                              <div className="col-span-3 flex items-center gap-2">
                                {handle}
                                <Input
                                  value={item.name}
                                  placeholder={t('dh1.newInventoryItem')}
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
                                  {t('dh1.inventoryQuantityShort')}
                                </span>
                                <Input
                                  type="number"
                                  min={1}
                                  step={1}
                                  defaultValue={item.quantity ?? ''}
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
                                  {t('dh1.inventoryWeightUnit')}
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  defaultValue={item.weight ?? ''}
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
                              <div className="space-y-1">
                                <span className="text-muted-foreground text-10px block leading-none">
                                  {t('dh1.inventoryPriceUnit')}
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step={1}
                                  defaultValue={item.price ?? ''}
                                  placeholder="0"
                                  aria-label={t('dh1.inventoryPrice')}
                                  onChange={(e) =>
                                    updateInventoryItem(item.id, {
                                      price: parsePrice(e.target.value),
                                    })
                                  }
                                  className="h-8 text-sm"
                                />
                              </div>
                              <div className="col-span-3 flex items-center justify-end gap-1">
                                <Checkbox
                                  checked={readStatus(item) === 'lost'}
                                  aria-label={t('dh1.inventoryLost')}
                                  onCheckedChange={(checked) =>
                                    updateInventoryItem(item.id, {
                                      status: checked ? 'lost' : 'default',
                                    })
                                  }
                                />
                                <Label className="text-xs">
                                  {t('dh1.inventoryLost')}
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
                                          'dh1.addNotesPlaceholder',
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
                        placeholder={t('dh1.newInventoryItem')}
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
                    <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_3rem_3.5rem_3.5rem] gap-2 px-1 text-xs md:grid">
                      {/* Ярлык встаёт над названием: в просмотре ручки нет,
                            поэтому слева в строке только чекбокс «потеряно»
                            и его зазор. */}
                      <span className="pl-6">{t('common.items')}</span>
                      <span className="text-right">{t('common.quantity')}</span>
                      <span className="text-right">{t('common.weight')}</span>
                      <span className="text-right">
                        {t('dh1.inventoryPrice')}
                      </span>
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
                                'hover:bg-muted/50 grid grid-cols-3 items-center gap-x-3 gap-y-0.5 rounded p-1.5 text-sm transition-colors md:grid-cols-[minmax(0,1fr)_3rem_3.5rem_3.5rem] md:gap-2',
                                lost && 'text-muted-foreground',
                              )}
                            >
                              {(handle) => (
                                <>
                                  <div className="col-span-3 flex min-w-0 items-center gap-1.5 md:col-span-1">
                                    {handle}
                                    <Checkbox
                                      checked={lost}
                                      disabled={readOnly}
                                      aria-label={t('dh1.inventoryLost')}
                                      title={t('dh1.inventoryLost')}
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
                                              'dh1.addNotesPlaceholder',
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
                                  <div className="flex flex-col items-start leading-tight md:items-end">
                                    <span className="text-muted-foreground text-10px md:hidden">
                                      {t('dh1.inventoryPrice')}
                                    </span>
                                    <span>{formatPrice(readPrice(item))}</span>
                                  </div>
                                </>
                              )}
                            </SortableItem>
                          );
                        })}
                      </SortableRows>
                    ) : (
                      <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-sm italic">
                        {t('dh1.noInventoryItems')}
                      </p>
                    )}
                    {currentInventory.length > 0 && (
                      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-1 pt-1 text-sm font-medium">
                        <span className="mr-auto">
                          {t('dh1.inventoryTotals')}
                        </span>
                        <span>
                          {t('dh1.inventoryPrice')}:{' '}
                          <span className="text-foreground">
                            {formatPrice(totalPrice)}
                          </span>
                        </span>
                      </div>
                    )}
                    {!readOnly && (
                      <div className="pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={addEmptyInventoryItem}
                        >
                          <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                        </Button>
                      </div>
                    )}
                  </>
                )}
                <CarrySummary
                  title={t('dh1.carrySection')}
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
                    total: t('dh1.totalCarriedWeight'),
                    carry: t('dh1.carryWeight'),
                    lift: t('dh1.liftWeight'),
                    push: t('dh1.pushWeight'),
                    armor: t('dh1.carryArmor'),
                    weapons: t('dh1.carryWeapons'),
                    inventory: t('dh1.carryInventory'),
                    free: t('dh1.carryFree'),
                    overload: t('dh1.carryOver'),
                    encumbered: t('dh1.encumbered'),
                    capped: t('dh1.carryCapped'),
                    notes: t('dh1.carryNotes'),
                    notesHint: t('dh1.carryNotesHint'),
                    unit: t('dh1.carryUnit'),
                    how: t('dh1.carryHow'),
                    sb: t('dh1.carrySb'),
                    tb: t('dh1.carryTb'),
                    howWeight: t('dh1.carryHowWeight'),
                    bar: t('dh1.carryBarLabel', {
                      armor: formatKg(carryBreakdown.armor),
                      weapons: formatKg(carryBreakdown.weapons),
                      inventory: formatKg(carryBreakdown.inventory),
                      carry: formatKg(carryValues.carry),
                    }),
                    howLimits: t('dh1.carryHowLimits'),
                    howSb: t('dh1.carryHowSb'),
                    howTb: t('dh1.carryHowTb'),
                    howSbExample: t('dh1.carryHowSbExample', {
                      value: strengthTotal,
                      bonus: strengthBonus,
                    }),
                    howTbExample: t('dh1.carryHowTbExample', {
                      value: toughnessTotal,
                      bonus: toughnessBonus,
                    }),
                    howFormula: t('dh1.carryHowFormula', {
                      sb: strengthBonus,
                      tb: toughnessBonus,
                      sum: strengthBonus + toughnessBonus,
                      carry: formatKg(carryValues.carry),
                      lift: formatKg(carryValues.lift),
                      push: formatKg(carryValues.push),
                    }),
                    howOverload: t('dh1.carryHowOverload'),
                    howRounding: t('dh1.carryHowRounding'),
                  }}
                  encumbered={carryEncumbered}
                  capped={carryValues.capped}
                  notes={draft.draft.carry.notes ?? ''}
                  notesEditing={editMode}
                  onNotesBlur={setCarryNotes}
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
