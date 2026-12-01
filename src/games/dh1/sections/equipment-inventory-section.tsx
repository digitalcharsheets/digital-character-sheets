// src/games/dh1/sections/equipment-inventory-section.tsx
'use client';

import * as React from 'react';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import {
  ChevronDown,
  ChevronRight,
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
  SortableDropZone,
  SortableItem,
  SortableRows,
  useCharacterContext,
  useTranslation,
} from '@/games/plugin-host';
import { CarrySummary } from '@/games/shared/carry-summary';
import { moveItem } from '@/games/shared/collection';
import { cn } from '@/lib/utils';

import { carriedWeight, carryLimits, formatKg, isEncumbered } from '../carry';
import { statBonus, statTotal } from '../dh-stats';
import {
  equipmentPrice,
  inventoryTotals,
  readPrice,
  readQuantity,
  readStatus,
  readWeight,
} from '../inventory';
import {
  ArmorPiece,
  BodyPart,
  MeleeWeapon,
  RangedWeapon,
  type DH1Character,
} from '../types';
import { clampThrones, collectMonthlyIncome } from '../wealth';
import { CustomResourceCounter } from './custom-resource-counter';
import { EditSaveButton } from './dh-ui-helpers';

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

const ARMOR_TYPES = [
  'Primitive',
  'Advanced',
  'Flak',
  'Mesh',
  'Carapace',
  'Power',
  'Force',
];

/**
 * В сохранённых листах мог остаться `Flack` (значение прежнего селекта):
 * сравниваем и показываем его как `Flak`, иначе селект не находил опцию, а
 * лист рисовал сырую строку вместо перевода.
 */
const ARMOR_TYPE_ALIASES: Readonly<Record<string, string>> = { Flack: 'Flak' };

function normalizeArmorType(type: string | null | undefined): string {
  if (!type) return '';
  return ARMOR_TYPE_ALIASES[type] ?? type;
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

interface EquipmentInventorySectionProps {
  character: DH1Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  onEditingChange?: (val: boolean) => void;
}

export const EquipmentInventorySection = React.forwardRef<
  { saveAll: () => void },
  EquipmentInventorySectionProps
>(
  (
    {
      character,
      isCompactView,
      isPhoneView,
      activeCompactSection,
      onEditingChange,
    },
    ref,
  ) => {
    const { updateCharacter, hideNotes, showEditButtons, readOnly } =
      useCharacterContext();
    const { t } = useTranslation();

    const [isWealthEditing, setIsWealthEditing] = React.useState(false);
    const [isArmorEditing, setIsArmorEditing] = React.useState(false);
    const [isMeleeWeaponsEditing, setIsMeleeWeaponsEditing] =
      React.useState(false);
    const [isRangedWeaponsEditing, setIsRangedWeaponsEditing] =
      React.useState(false);
    // Новый элемент рендерится только в раскрытом «Не экипировано»:
    // после добавления раскрываем нужный аккордеон, иначе клик по кнопке
    // выглядит как «ничего не произошло».
    const [openWeaponSlot, setOpenWeaponSlot] = React.useState<
      'melee' | 'ranged' | null
    >(null);
    const [isInventoryEditing, setIsInventoryEditing] = React.useState(false);
    const [isEquipmentSectionOpen, setIsEquipmentSectionOpen] =
      React.useState(true);
    const [isInventorySectionOpen, setIsInventorySectionOpen] =
      React.useState(true);
    const [isArmorExpanded, setIsArmorExpanded] = React.useState(false);

    const [editableWealth, setEditableWealth] = React.useState({
      throneGelt: character.wealth?.throneGelt ?? 0,
      monthlyIncome: character.wealth?.monthlyIncome ?? 0,
      notes: character.wealth?.notes ?? '',
    });
    const [editableEquipment, setEditableEquipment] = React.useState(
      character.equipment ?? defaultEquipment,
    );
    const [editableInventory, setEditableInventory] = React.useState(
      character.inventory ?? [],
    );
    const [newInventoryItem, setNewInventoryItem] = React.useState('');

    const handleSaveWealth = React.useCallback(() => {
      updateCharacter(character.id, { wealth: editableWealth });
      setIsWealthEditing(false);
    }, [character.id, editableWealth, updateCharacter]);
    const isAnyEditing =
      isWealthEditing ||
      isArmorEditing ||
      isMeleeWeaponsEditing ||
      isRangedWeaponsEditing ||
      isInventoryEditing;

    /**
     * Свежий снимок оборудования в `editableEquipment` перед правкой.
     *
     * Без него переключение «Экипировано» в режиме просмотра терялось: снимок
     * оставался от монтирования секции, и сохранение писало старые флаги.
     * Если другая секция уже правится, снимок не берём — иначе пропадут её
     * несохранённые изменения.
     */
    const beginEquipmentEditing = (open: () => void) => {
      if (!isAnyEditing) {
        setEditableEquipment(
          JSON.parse(JSON.stringify(character.equipment ?? defaultEquipment)),
        );
      }
      open();
    };

    const handleSaveArmor = React.useCallback(() => {
      const base = character.equipment ?? defaultEquipment;
      updateCharacter(character.id, {
        equipment: { ...base, armor: editableEquipment.armor },
      });
      setIsArmorEditing(false);
    }, [character.id, character.equipment, editableEquipment, updateCharacter]);
    const handleSaveMeleeWeapons = React.useCallback(() => {
      const base = character.equipment ?? defaultEquipment;
      updateCharacter(character.id, {
        equipment: {
          ...base,
          weapons: {
            ...(base.weapons ?? defaultEquipment.weapons),
            melee: editableEquipment.weapons?.melee ?? [],
          },
        },
      });
      setIsMeleeWeaponsEditing(false);
    }, [character.id, character.equipment, editableEquipment, updateCharacter]);
    const handleSaveRangedWeapons = React.useCallback(() => {
      const base = character.equipment ?? defaultEquipment;
      updateCharacter(character.id, {
        equipment: {
          ...base,
          weapons: {
            ...(base.weapons ?? defaultEquipment.weapons),
            ranged: editableEquipment.weapons?.ranged ?? [],
          },
        },
      });
      setIsRangedWeaponsEditing(false);
    }, [character.id, character.equipment, editableEquipment, updateCharacter]);
    /** Общая часть: видимый список оружия -> сгруппированный массив. */
    const applyWeaponMove = (
      kind: 'melee' | 'ranged',
      next: ReturnType<typeof reorderWeaponGroup>,
    ) => {
      if (!next) return;
      const editing =
        kind === 'melee' ? isMeleeWeaponsEditing : isRangedWeaponsEditing;
      if (editing) {
        setEditableEquipment((prev) => ({
          ...prev,
          weapons: { ...prev.weapons, [kind]: next },
        }));
        return;
      }
      updateCharacter(character.id, {
        equipment: {
          ...character.equipment,
          weapons: { ...character.equipment.weapons, [kind]: next },
        },
      });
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

    const handleSaveInventory = React.useCallback(() => {
      updateCharacter(character.id, { inventory: editableInventory });
      setIsInventoryEditing(false);
    }, [character.id, editableInventory, updateCharacter]);

    /**
     * Порядок предметов — часть листа: в правке копится в `editableInventory`,
     * в просмотре сразу уходит в очередь сохранений (D7).
     */
    const reorderInventory = (from: number, to: number) => {
      if (isInventoryEditing) {
        setEditableInventory((prev) => moveItem(prev, from, to));
        return;
      }
      updateCharacter(character.id, {
        inventory: moveItem(character.inventory ?? [], from, to),
      });
    };

    React.useEffect(() => {
      onEditingChange?.(isAnyEditing);
    }, [isAnyEditing, onEditingChange]);

    React.useImperativeHandle(
      ref,
      () => ({
        // Сохранение всех секций сразу собирает оборудование одним патчем:
        // последовательные вызовы handleSave* писали бы каждый свою версию
        // от одного и того же снимка и затирали бы друг друга.
        saveAll: () => {
          if (
            isArmorEditing ||
            isMeleeWeaponsEditing ||
            isRangedWeaponsEditing
          ) {
            const base = character.equipment ?? defaultEquipment;
            updateCharacter(character.id, {
              equipment: {
                ...base,
                armor: isArmorEditing ? editableEquipment.armor : base.armor,
                weapons: {
                  melee: isMeleeWeaponsEditing
                    ? (editableEquipment.weapons?.melee ?? [])
                    : (base.weapons?.melee ?? []),
                  ranged: isRangedWeaponsEditing
                    ? (editableEquipment.weapons?.ranged ?? [])
                    : (base.weapons?.ranged ?? []),
                },
              },
            });
            setIsArmorEditing(false);
            setIsMeleeWeaponsEditing(false);
            setIsRangedWeaponsEditing(false);
          }
          if (isWealthEditing) handleSaveWealth();
          if (isInventoryEditing) handleSaveInventory();
        },
      }),
      [
        character.id,
        character.equipment,
        editableEquipment,
        isWealthEditing,
        isArmorEditing,
        isMeleeWeaponsEditing,
        isRangedWeaponsEditing,
        isInventoryEditing,
        handleSaveWealth,
        handleSaveInventory,
        updateCharacter,
      ],
    );

    const handleArmorChange = (
      part: BodyPart,
      field: keyof ArmorPiece,
      value: string,
    ) => {
      setEditableEquipment((prev) => {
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
      setEditableEquipment((prev) => ({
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
    const addMeleeWeapon = () => {
      const newWeapon: MeleeWeapon = {
        id: `melee-${Date.now()}`,
        name: t('dh1.newMeleeWeapon'),
        type: '',
        range: '',
        penetration: '',
        damage: '',
        traits: '',
        notes: '',
        equipped: false,
      };
      setEditableEquipment((prev) => ({
        ...prev,
        weapons: {
          ...prev.weapons,
          melee: [...(prev.weapons.melee ?? []), newWeapon],
        },
      }));
      setOpenWeaponSlot('melee');
    };
    const removeMeleeWeapon = (weaponId: string) => {
      setEditableEquipment((prev) => ({
        ...prev,
        weapons: {
          ...prev.weapons,
          melee: (prev.weapons.melee ?? []).filter((w) => w.id !== weaponId),
        },
      }));
    };

    const handleRangedWeaponChange = (
      weaponId: string,
      field: keyof Omit<RangedWeapon, 'id'>,
      value: string | number | boolean,
    ) => {
      setEditableEquipment((prev) => ({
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
      const newWeapon: RangedWeapon = {
        id: `ranged-${Date.now()}`,
        name: t('dh1.newRangedWeapon'),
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
      setEditableEquipment((prev) => ({
        ...prev,
        weapons: {
          ...prev.weapons,
          ranged: [...(prev.weapons.ranged ?? []), newWeapon],
        },
      }));
      setOpenWeaponSlot('ranged');
    };
    const removeRangedWeapon = (weaponId: string) => {
      setEditableEquipment((prev) => ({
        ...prev,
        weapons: {
          ...prev.weapons,
          ranged: (prev.weapons.ranged ?? []).filter((w) => w.id !== weaponId),
        },
      }));
    };

    const addInventoryItem = () => {
      if (newInventoryItem.trim() !== '') {
        setEditableInventory([
          ...editableInventory,
          {
            id: `new-inv-${Date.now()}`,
            name: newInventoryItem,
            status: 'default',
            notes: '',
            quantity: 1,
          },
        ]);
        setNewInventoryItem('');
      }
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

    // Каждая ветка берёт свой источник: правка одного вида оружия не должна
    // подменять отображение соседнего (иначе переключение в просмотре теряется).
    const storedEquipment = character.equipment ?? defaultEquipment;
    const currentEquipment = {
      armor: isArmorEditing ? editableEquipment.armor : storedEquipment.armor,
      weapons: {
        melee: isMeleeWeaponsEditing
          ? (editableEquipment.weapons?.melee ?? [])
          : (storedEquipment.weapons?.melee ?? []),
        ranged: isRangedWeaponsEditing
          ? (editableEquipment.weapons?.ranged ?? [])
          : (storedEquipment.weapons?.ranged ?? []),
      },
    };
    const currentInventory = isInventoryEditing
      ? editableInventory
      : (character.inventory ?? []);
    const inventoryIds = currentInventory.map((item) => item.id);
    const inventoryLabels = Object.fromEntries(
      currentInventory.map((item) => [item.id, item.name]),
    );
    const inventoryTotal = inventoryTotals(currentInventory);
    const totalPrice = inventoryTotal.price + equipmentPrice(currentEquipment);
    const strengthBonus = statBonus(
      statTotal(character.stats?.strength, character.statUpgrades?.strength),
    );
    const toughnessBonus = statBonus(
      statTotal(character.stats?.toughness, character.statUpgrades?.toughness),
    );
    const carryValues = carryLimits(strengthBonus + toughnessBonus);
    const carriedWeightValue = carriedWeight({
      inventory: currentInventory,
      equipment: currentEquipment,
    });
    const carryEncumbered = isEncumbered(carriedWeightValue, carryValues.carry);
    const equippedMeleeWeapons = (currentEquipment.weapons?.melee ?? []).filter(
      (w) => w.equipped,
    );
    const unequippedMeleeWeapons = (
      currentEquipment.weapons?.melee ?? []
    ).filter((w) => !w.equipped);
    const equippedRangedWeapons = (
      currentEquipment.weapons?.ranged ?? []
    ).filter((w) => w.equipped);
    const unequippedRangedWeapons = (
      currentEquipment.weapons?.ranged ?? []
    ).filter((w) => w.equipped === false || w.equipped === undefined);
    // Видимый порядок для перетаскивания: снаряжённые, затем раскрытые
    // «не экипировано». Свёрнутая группа не даёт строк-целей, но пустая
    // группа всё равно принимает бросок через dashed-зону.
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
    // Пустая группа — dashed-зона: у неё нет карточки, на которую можно
    // бросить, поэтому место группы регистрируется отдельной целью. Гостю
    // зона не нужна: ручек у него нет.
    const meleeDropZoneIds = readOnly
      ? []
      : [
          ...(equippedMeleeWeapons.length === 0
            ? [MELEE_EQUIPPED_DROP_ZONE]
            : []),
          ...(unequippedMeleeWeapons.length === 0
            ? [MELEE_UNEQUIPPED_DROP_ZONE]
            : []),
        ];
    const rangedDropZoneIds = readOnly
      ? []
      : [
          ...(equippedRangedWeapons.length === 0
            ? [RANGED_EQUIPPED_DROP_ZONE]
            : []),
          ...(unequippedRangedWeapons.length === 0
            ? [RANGED_UNEQUIPPED_DROP_ZONE]
            : []),
        ];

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
              <CollapsibleTrigger asChild>
                <Button size="icon" variant="ghost">
                  <ChevronRight
                    className={cn(
                      'h-4 w-4 transition-transform',
                      isEquipmentSectionOpen && 'rotate-90',
                    )}
                  />
                  <span className="sr-only">{t('dh1.toggleEquipment')}</span>
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <div className={cn('space-y-6', isCompactView ? 'p-3' : 'p-6')}>
                <div>
                  <Collapsible
                    open={!isPhoneView || isArmorExpanded}
                    onOpenChange={setIsArmorExpanded}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <CollapsibleTrigger asChild disabled={!isPhoneView}>
                        <div
                          className={cn(
                            'flex items-center gap-2',
                            isPhoneView && 'cursor-pointer',
                          )}
                        >
                          <h4 className="text-lg font-semibold">
                            {t('dh1.armor')}
                          </h4>
                          {isPhoneView && (
                            <ChevronDown
                              className={cn(
                                'h-4 w-4 transition-transform',
                                isArmorExpanded && 'rotate-180',
                              )}
                            />
                          )}
                        </div>
                      </CollapsibleTrigger>
                      {(showEditButtons || isArmorEditing) && (
                        <EditSaveButton
                          editing={isArmorEditing}
                          onEdit={() =>
                            beginEquipmentEditing(() => setIsArmorEditing(true))
                          }
                          onSave={handleSaveArmor}
                        />
                      )}
                    </div>
                    <CollapsibleContent
                      forceMount={!isPhoneView ? true : undefined}
                    >
                      {isPhoneView ? (
                        <div className="space-y-2">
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
                                  {isArmorEditing ? (
                                    <>
                                      <div className="space-y-1">
                                        <Label>{t('dh1.armorAp')}</Label>
                                        <Input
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
                                            handleArmorChange(
                                              part,
                                              'type',
                                              value,
                                            )
                                          }
                                        >
                                          <SelectTrigger className="h-7 text-xs">
                                            <SelectValue
                                              placeholder={t('dh1.armorType')}
                                            />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {ARMOR_TYPE_OPTIONS.map(
                                              (option) => (
                                                <SelectItem
                                                  key={option.value}
                                                  value={option.value}
                                                >
                                                  {option.label}
                                                </SelectItem>
                                              ),
                                            )}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                      <div className="col-span-2 space-y-1">
                                        <Label>{t('dh1.armorMods')}</Label>
                                        <Input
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
                                          <SelectTrigger className="h-7 text-xs">
                                            <SelectValue
                                              placeholder={t(
                                                'dh1.armorQuality',
                                              )}
                                            />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {ARMOR_QUALITY_OPTIONS.map(
                                              (option) => (
                                                <SelectItem
                                                  key={option.value}
                                                  value={option.value}
                                                >
                                                  {option.label}
                                                </SelectItem>
                                              ),
                                            )}
                                          </SelectContent>
                                        </Select>
                                      </div>
                                      <div className="space-y-1">
                                        <Label>{t('common.weight')}</Label>
                                        <Input
                                          className="h-7 text-xs"
                                          value={armorPiece?.weight ?? ''}
                                          onChange={(e) =>
                                            handleArmorChange(
                                              part,
                                              'weight',
                                              e.target.value,
                                            )
                                          }
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <Label>{t('dh1.inventoryPrice')}</Label>
                                        <Input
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
                                          {t('common.weight')}:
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
                      ) : (
                        <div className="rounded-lg border p-2">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t('dh1.armorLocation')}</TableHead>
                                <TableHead>{t('dh1.armorAp')}</TableHead>
                                <TableHead>{t('dh1.armorType')}</TableHead>
                                <TableHead>{t('dh1.armorMods')}</TableHead>
                                <TableHead>{t('dh1.armorQuality')}</TableHead>
                                <TableHead>{t('common.weight')}</TableHead>
                                <TableHead>{t('dh1.inventoryPrice')}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {bodyParts.map((part) => {
                                const armorPiece = currentEquipment.armor[part];
                                return (
                                  <TableRow key={part}>
                                    <TableCell className="font-medium">
                                      {bodyPartTranslations[part]}
                                    </TableCell>
                                    {isArmorEditing ? (
                                      <>
                                        <TableCell>
                                          <Input
                                            type="number"
                                            className="h-8 w-16"
                                            value={armorPiece?.ap ?? ''}
                                            onChange={(e) =>
                                              handleArmorChange(
                                                part,
                                                'ap',
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </TableCell>
                                        <TableCell>
                                          <Select
                                            value={normalizeArmorType(
                                              armorPiece?.type,
                                            )}
                                            onValueChange={(value) =>
                                              handleArmorChange(
                                                part,
                                                'type',
                                                value,
                                              )
                                            }
                                          >
                                            <SelectTrigger className="h-8">
                                              <SelectValue
                                                placeholder={t('dh1.armorType')}
                                              />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {ARMOR_TYPE_OPTIONS.map(
                                                (option) => (
                                                  <SelectItem
                                                    key={option.value}
                                                    value={option.value}
                                                  >
                                                    {option.label}
                                                  </SelectItem>
                                                ),
                                              )}
                                            </SelectContent>
                                          </Select>
                                        </TableCell>
                                        <TableCell>
                                          <Input
                                            className="h-8"
                                            value={armorPiece?.mods ?? ''}
                                            onChange={(e) =>
                                              handleArmorChange(
                                                part,
                                                'mods',
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </TableCell>
                                        <TableCell>
                                          <Select
                                            value={
                                              armorPiece?.quality ?? 'none'
                                            }
                                            onValueChange={(value) =>
                                              handleArmorChange(
                                                part,
                                                'quality',
                                                value,
                                              )
                                            }
                                          >
                                            <SelectTrigger className="h-8">
                                              <SelectValue
                                                placeholder={t(
                                                  'dh1.armorQuality',
                                                )}
                                              />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {ARMOR_QUALITY_OPTIONS.map(
                                                (option) => (
                                                  <SelectItem
                                                    key={option.value}
                                                    value={option.value}
                                                  >
                                                    {option.label}
                                                  </SelectItem>
                                                ),
                                              )}
                                            </SelectContent>
                                          </Select>
                                        </TableCell>
                                        <TableCell>
                                          <Input
                                            className="h-8"
                                            value={armorPiece?.weight ?? ''}
                                            onChange={(e) =>
                                              handleArmorChange(
                                                part,
                                                'weight',
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </TableCell>
                                        <TableCell>
                                          <Input
                                            type="number"
                                            min={0}
                                            className="h-8 w-16"
                                            value={armorPiece?.price ?? ''}
                                            onChange={(e) =>
                                              handleArmorChange(
                                                part,
                                                'price',
                                                e.target.value,
                                              )
                                            }
                                          />
                                        </TableCell>
                                      </>
                                    ) : (
                                      <>
                                        <TableCell>
                                          {armorPiece?.ap ?? '-'}
                                        </TableCell>
                                        <TableCell>
                                          {displayArmorType(armorPiece?.type)}
                                        </TableCell>
                                        <TableCell>
                                          {armorPiece?.mods ?? '-'}
                                        </TableCell>
                                        <TableCell>
                                          {displayQuality(armorPiece?.quality)}
                                        </TableCell>
                                        <TableCell>
                                          {armorPiece?.weight || '-'}
                                        </TableCell>
                                        <TableCell>
                                          {armorPiece?.price ?? '-'}
                                        </TableCell>
                                      </>
                                    )}
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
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
                    {isMeleeWeaponsEditing && (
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

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <h4 className="text-lg font-semibold">
                          {t('dh1.meleeWeapons')}
                        </h4>
                        {(showEditButtons || isMeleeWeaponsEditing) && (
                          <EditSaveButton
                            editing={isMeleeWeaponsEditing}
                            onEdit={() =>
                              beginEquipmentEditing(() =>
                                setIsMeleeWeaponsEditing(true),
                              )
                            }
                            onSave={handleSaveMeleeWeapons}
                          />
                        )}
                      </div>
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
                                  {isMeleeWeaponsEditing ? (
                                    <Input
                                      defaultValue={weapon.name}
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
                                            size="icon"
                                            className="h-7 w-7 max-md:h-10 max-md:w-10"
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
                                            {...(isMeleeWeaponsEditing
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
                                                    updateCharacter(
                                                      character.id,
                                                      {
                                                        equipment: {
                                                          ...character.equipment,
                                                          weapons: {
                                                            ...character
                                                              .equipment
                                                              .weapons,
                                                            melee: (
                                                              character
                                                                .equipment
                                                                .weapons
                                                                .melee ?? []
                                                            ).map((w) =>
                                                              w.id === weapon.id
                                                                ? {
                                                                    ...w,
                                                                    notes:
                                                                      e.target
                                                                        .value,
                                                                  }
                                                                : w,
                                                            ),
                                                          },
                                                        },
                                                      },
                                                    ),
                                                })}
                                            placeholder={t(
                                              'dh1.addNotesPlaceholder',
                                            )}
                                            className="mt-2 min-h-[100px] text-sm"
                                          />
                                        </PopoverContent>
                                      </Popover>
                                    )}
                                    {isMeleeWeaponsEditing && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 max-md:h-10 max-md:w-10"
                                        onClick={() =>
                                          removeMeleeWeapon(weapon.id)
                                        }
                                      >
                                        <Trash2 className="text-destructive h-4 w-4" />
                                      </Button>
                                    )}
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  {isMeleeWeaponsEditing ? (
                                    <>
                                      <div className="space-y-1">
                                        {' '}
                                        <Label>
                                          {t('dh1.weaponType')}
                                        </Label>{' '}
                                        <Input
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
                                        <Label>{t('common.weight')}</Label>
                                        <Input
                                          defaultValue={weapon.weight ?? ''}
                                          onChange={(e) =>
                                            handleMeleeWeaponChange(
                                              weapon.id,
                                              'weight',
                                              e.target.value,
                                            )
                                          }
                                          className="h-7 text-xs"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <Label>{t('dh1.inventoryPrice')}</Label>
                                        <Input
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
                                          {t('common.weight')}:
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
                                    onCheckedChange={(c) =>
                                      isMeleeWeaponsEditing
                                        ? handleMeleeWeaponChange(
                                            weapon.id,
                                            'equipped',
                                            !!c,
                                          )
                                        : updateCharacter(character.id, {
                                            equipment: {
                                              ...character.equipment,
                                              weapons: {
                                                ...character.equipment.weapons,
                                                melee: (
                                                  character.equipment.weapons
                                                    .melee ?? []
                                                ).map((w) =>
                                                  w.id === weapon.id
                                                    ? { ...w, equipped: !!c }
                                                    : w,
                                                ),
                                              },
                                            },
                                          })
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
                        {!readOnly && equippedMeleeWeapons.length === 0 && (
                          <SortableDropZone id={MELEE_EQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        )}
                      </div>
                    </div>
                    <Accordion
                      type="single"
                      collapsible
                      className="w-full"
                      value={
                        openWeaponSlot === 'melee' ? 'unequipped-melee' : ''
                      }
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
                                      {isMeleeWeaponsEditing ? (
                                        <Input
                                          defaultValue={weapon.name}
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
                                                size="icon"
                                                className="h-7 w-7 max-md:h-10 max-md:w-10"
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
                                                defaultValue={
                                                  weapon.notes || ''
                                                }
                                                {...(isMeleeWeaponsEditing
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
                                                        updateCharacter(
                                                          character.id,
                                                          {
                                                            equipment: {
                                                              ...character.equipment,
                                                              weapons: {
                                                                ...character
                                                                  .equipment
                                                                  .weapons,
                                                                melee: (
                                                                  character
                                                                    .equipment
                                                                    .weapons
                                                                    .melee ?? []
                                                                ).map((w) =>
                                                                  w.id ===
                                                                  weapon.id
                                                                    ? {
                                                                        ...w,
                                                                        notes:
                                                                          e
                                                                            .target
                                                                            .value,
                                                                      }
                                                                    : w,
                                                                ),
                                                              },
                                                            },
                                                          },
                                                        ),
                                                    })}
                                                placeholder={t(
                                                  'dh1.addNotesPlaceholder',
                                                )}
                                                className="mt-2 min-h-[100px] text-sm"
                                              />
                                            </PopoverContent>
                                          </Popover>
                                        )}
                                        {isMeleeWeaponsEditing && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 max-md:h-10 max-md:w-10"
                                            onClick={() =>
                                              removeMeleeWeapon(weapon.id)
                                            }
                                          >
                                            <Trash2 className="text-destructive h-4 w-4" />
                                          </Button>
                                        )}
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                      {isMeleeWeaponsEditing ? (
                                        <>
                                          <div className="space-y-1">
                                            {' '}
                                            <Label>
                                              {t('dh1.weaponType')}
                                            </Label>{' '}
                                            <Input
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
                                            <Label>{t('common.weight')}</Label>
                                            <Input
                                              defaultValue={weapon.weight ?? ''}
                                              onChange={(e) =>
                                                handleMeleeWeaponChange(
                                                  weapon.id,
                                                  'weight',
                                                  e.target.value,
                                                )
                                              }
                                              className="h-7 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <Label>
                                              {t('dh1.inventoryPrice')}
                                            </Label>
                                            <Input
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
                                              {t('common.weight')}:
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
                                        onCheckedChange={(c) =>
                                          isMeleeWeaponsEditing
                                            ? handleMeleeWeaponChange(
                                                weapon.id,
                                                'equipped',
                                                !!c,
                                              )
                                            : updateCharacter(character.id, {
                                                equipment: {
                                                  ...character.equipment,
                                                  weapons: {
                                                    ...character.equipment
                                                      .weapons,
                                                    melee: (
                                                      character.equipment
                                                        .weapons.melee ?? []
                                                    ).map((w) =>
                                                      w.id === weapon.id
                                                        ? {
                                                            ...w,
                                                            equipped: !!c,
                                                          }
                                                        : w,
                                                    ),
                                                  },
                                                },
                                              })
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
                        {!readOnly && unequippedMeleeWeapons.length === 0 && (
                          <SortableDropZone id={MELEE_UNEQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        )}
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
                    {isRangedWeaponsEditing && (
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

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <h4 className="text-lg font-semibold">
                          {t('dh1.rangedWeapons')}
                        </h4>
                        {(showEditButtons || isRangedWeaponsEditing) && (
                          <EditSaveButton
                            editing={isRangedWeaponsEditing}
                            onEdit={() =>
                              beginEquipmentEditing(() =>
                                setIsRangedWeaponsEditing(true),
                              )
                            }
                            onSave={handleSaveRangedWeapons}
                          />
                        )}
                      </div>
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
                                  {isRangedWeaponsEditing ? (
                                    <Input
                                      defaultValue={weapon.name}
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
                                            size="icon"
                                            className="h-7 w-7 max-md:h-10 max-md:w-10"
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
                                            {...(isRangedWeaponsEditing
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
                                                    updateCharacter(
                                                      character.id,
                                                      {
                                                        equipment: {
                                                          ...character.equipment,
                                                          weapons: {
                                                            ...character
                                                              .equipment
                                                              .weapons,
                                                            ranged: (
                                                              character
                                                                .equipment
                                                                .weapons
                                                                .ranged ?? []
                                                            ).map((w) =>
                                                              w.id === weapon.id
                                                                ? {
                                                                    ...w,
                                                                    notes:
                                                                      e.target
                                                                        .value,
                                                                  }
                                                                : w,
                                                            ),
                                                          },
                                                        },
                                                      },
                                                    ),
                                                })}
                                            placeholder={t(
                                              'dh1.addNotesPlaceholder',
                                            )}
                                            className="mt-2 min-h-[100px] text-sm"
                                          />
                                        </PopoverContent>
                                      </Popover>
                                    )}
                                    {isRangedWeaponsEditing && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 max-md:h-10 max-md:w-10"
                                        onClick={() =>
                                          removeRangedWeapon(weapon.id)
                                        }
                                      >
                                        <Trash2 className="text-destructive h-4 w-4" />
                                      </Button>
                                    )}
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  {isRangedWeaponsEditing ? (
                                    <>
                                      <div className="space-y-1">
                                        {' '}
                                        <Label>
                                          {t('dh1.weaponType')}
                                        </Label>{' '}
                                        <Input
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
                                        <Label>{t('common.weight')}</Label>
                                        <Input
                                          defaultValue={weapon.weight ?? ''}
                                          onChange={(e) =>
                                            handleRangedWeaponChange(
                                              weapon.id,
                                              'weight',
                                              e.target.value,
                                            )
                                          }
                                          className="h-7 text-xs"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <Label>{t('dh1.inventoryPrice')}</Label>
                                        <Input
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
                                          {t('common.weight')}:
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
                                    onCheckedChange={(c) =>
                                      isRangedWeaponsEditing
                                        ? handleRangedWeaponChange(
                                            weapon.id,
                                            'equipped',
                                            !!c,
                                          )
                                        : updateCharacter(character.id, {
                                            equipment: {
                                              ...character.equipment,
                                              weapons: {
                                                ...character.equipment.weapons,
                                                ranged: (
                                                  character.equipment.weapons
                                                    .ranged ?? []
                                                ).map((w) =>
                                                  w.id === weapon.id
                                                    ? { ...w, equipped: !!c }
                                                    : w,
                                                ),
                                              },
                                            },
                                          })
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
                        {!readOnly && equippedRangedWeapons.length === 0 && (
                          <SortableDropZone id={RANGED_EQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        )}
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
                                      {isRangedWeaponsEditing ? (
                                        <Input
                                          defaultValue={weapon.name}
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
                                                size="icon"
                                                className="h-7 w-7 max-md:h-10 max-md:w-10"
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
                                                defaultValue={
                                                  weapon.notes || ''
                                                }
                                                {...(isRangedWeaponsEditing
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
                                                        updateCharacter(
                                                          character.id,
                                                          {
                                                            equipment: {
                                                              ...character.equipment,
                                                              weapons: {
                                                                ...character
                                                                  .equipment
                                                                  .weapons,
                                                                ranged: (
                                                                  character
                                                                    .equipment
                                                                    .weapons
                                                                    .ranged ??
                                                                  []
                                                                ).map((w) =>
                                                                  w.id ===
                                                                  weapon.id
                                                                    ? {
                                                                        ...w,
                                                                        notes:
                                                                          e
                                                                            .target
                                                                            .value,
                                                                      }
                                                                    : w,
                                                                ),
                                                              },
                                                            },
                                                          },
                                                        ),
                                                    })}
                                                placeholder={t(
                                                  'dh1.addNotesPlaceholder',
                                                )}
                                                className="mt-2 min-h-[100px] text-sm"
                                              />
                                            </PopoverContent>
                                          </Popover>
                                        )}
                                        {isRangedWeaponsEditing && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 max-md:h-10 max-md:w-10"
                                            onClick={() =>
                                              removeRangedWeapon(weapon.id)
                                            }
                                          >
                                            <Trash2 className="text-destructive h-4 w-4" />
                                          </Button>
                                        )}
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                      {isRangedWeaponsEditing ? (
                                        <>
                                          <div className="space-y-1">
                                            {' '}
                                            <Label>
                                              {t('dh1.weaponType')}
                                            </Label>{' '}
                                            <Input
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
                                            <Label>{t('common.weight')}</Label>
                                            <Input
                                              defaultValue={weapon.weight ?? ''}
                                              onChange={(e) =>
                                                handleRangedWeaponChange(
                                                  weapon.id,
                                                  'weight',
                                                  e.target.value,
                                                )
                                              }
                                              className="h-7 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <Label>
                                              {t('dh1.inventoryPrice')}
                                            </Label>
                                            <Input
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
                                              {t('common.weight')}:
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
                                        onCheckedChange={(c) =>
                                          isRangedWeaponsEditing
                                            ? handleRangedWeaponChange(
                                                weapon.id,
                                                'equipped',
                                                !!c,
                                              )
                                            : updateCharacter(character.id, {
                                                equipment: {
                                                  ...character.equipment,
                                                  weapons: {
                                                    ...character.equipment
                                                      .weapons,
                                                    ranged: (
                                                      character.equipment
                                                        .weapons.ranged ?? []
                                                    ).map((w) =>
                                                      w.id === weapon.id
                                                        ? {
                                                            ...w,
                                                            equipped: !!c,
                                                          }
                                                        : w,
                                                    ),
                                                  },
                                                },
                                              })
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
                        {!readOnly && unequippedRangedWeapons.length === 0 && (
                          <SortableDropZone id={RANGED_UNEQUIPPED_DROP_ZONE}>
                            {t('dh1.dropWeaponHere')}
                          </SortableDropZone>
                        )}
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
              <CollapsibleTrigger asChild>
                <Button size="icon" variant="ghost">
                  <ChevronRight
                    className={cn(
                      'h-4 w-4 transition-transform',
                      isInventorySectionOpen && 'rotate-90',
                    )}
                  />
                  <span className="sr-only">{t('dh1.toggleInventory')}</span>
                </Button>
              </CollapsibleTrigger>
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
                                character.wealth?.notes ? 'secondary' : 'ghost'
                              }
                              size="icon"
                              className="h-6 w-6 shrink-0"
                            >
                              <InfoIcon className="h-4 w-4" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-64">
                            <Label className="mb-2 block text-xs">
                              {t('dh1.wealthNotes')}
                            </Label>
                            <Textarea
                              defaultValue={character.wealth?.notes || ''}
                              onBlur={(e) =>
                                updateCharacter(character.id, {
                                  wealth: {
                                    ...(character.wealth ?? {
                                      throneGelt: 0,
                                      monthlyIncome: 0,
                                    }),
                                    notes: e.target.value,
                                  },
                                })
                              }
                              placeholder={t('dh1.wealthNotesPlaceholder')}
                              className="min-h-[100px] text-sm"
                            />
                          </PopoverContent>
                        </Popover>
                      )}
                    </div>
                    {(showEditButtons || isWealthEditing) && (
                      <EditSaveButton
                        editing={isWealthEditing}
                        onEdit={() => {
                          setEditableWealth({
                            throneGelt: character.wealth?.throneGelt ?? 0,
                            monthlyIncome: character.wealth?.monthlyIncome ?? 0,
                            notes: character.wealth?.notes ?? '',
                          });
                          setIsWealthEditing(true);
                        }}
                        onSave={handleSaveWealth}
                      />
                    )}
                  </div>
                  {isWealthEditing ? (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-1">
                        <Label>{t('dh1.throneGelt')}</Label>
                        <Input
                          type="number"
                          value={
                            editableWealth.throneGelt === 0
                              ? ''
                              : editableWealth.throneGelt
                          }
                          min={0}
                          max={1_000_000_000}
                          step={1}
                          onChange={(e) =>
                            setEditableWealth((prev) => ({
                              ...prev,
                              throneGelt: clampThrones(e.target.value),
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t('dh1.monthlyIncome')}</Label>
                        <Input
                          type="number"
                          value={
                            editableWealth.monthlyIncome === 0
                              ? ''
                              : editableWealth.monthlyIncome
                          }
                          min={0}
                          max={1_000_000_000}
                          step={1}
                          onChange={(e) =>
                            setEditableWealth((prev) => ({
                              ...prev,
                              monthlyIncome: clampThrones(e.target.value),
                            }))
                          }
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 text-sm font-medium md:grid-cols-2">
                      <div className="bg-background flex items-center justify-between rounded border p-2">
                        <span>{t('dh1.throneGelt')}:</span>{' '}
                        <span className="text-primary font-bold">
                          {character.wealth?.throneGelt ?? 0}
                        </span>
                      </div>
                      <div className="bg-background flex items-center justify-between rounded border p-2">
                        <span>{t('dh1.monthlyIncome')}:</span>{' '}
                        <span className="text-primary font-bold">
                          {character.wealth?.monthlyIncome ?? 0}
                        </span>
                      </div>
                    </div>
                  )}
                  {!isWealthEditing &&
                    (character.wealth?.monthlyIncome ?? 0) > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-3"
                        data-testid="dh1-collect-salary"
                        title={t('dh1.collectSalaryHint')}
                        onClick={() =>
                          updateCharacter(character.id, {
                            wealth: collectMonthlyIncome(
                              character.wealth ?? {
                                throneGelt: 0,
                                monthlyIncome: 0,
                              },
                            ),
                          })
                        }
                      >
                        <Coins className="mr-2 h-4 w-4" />
                        {t('dh1.collectSalary')}
                      </Button>
                    )}
                </div>
                <div className="bg-card space-y-4 rounded-lg border p-4 shadow-sm">
                  <div className="flex items-center justify-between border-b pb-2">
                    <h4 className="text-lg font-semibold">
                      {t('common.items')}
                    </h4>
                    {(showEditButtons || isInventoryEditing) && (
                      <EditSaveButton
                        editing={isInventoryEditing}
                        onEdit={() => {
                          // Снимок берётся в момент входа в правку: переключения
                          // «потеряно» из режима просмотра не должны откатиться.
                          setEditableInventory(character.inventory ?? []);
                          setIsInventoryEditing(true);
                        }}
                        onSave={handleSaveInventory}
                      />
                    )}
                  </div>
                  {isInventoryEditing ? (
                    <div className="space-y-2">
                      <SortableRows
                        ids={inventoryIds}
                        labelById={inventoryLabels}
                        onReorder={reorderInventory}
                      >
                        {editableInventory.map((item) => (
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
                                    defaultValue={item.name}
                                    aria-label={t('common.items')}
                                    onChange={(e) =>
                                      setEditableInventory(
                                        editableInventory.map((i) =>
                                          i.id === item.id
                                            ? { ...i, name: e.target.value }
                                            : i,
                                        ),
                                      )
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
                                      setEditableInventory(
                                        editableInventory.map((i) =>
                                          i.id === item.id
                                            ? {
                                                ...i,
                                                quantity: parseQuantity(
                                                  e.target.value,
                                                ),
                                              }
                                            : i,
                                        ),
                                      )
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
                                      setEditableInventory(
                                        editableInventory.map((i) =>
                                          i.id === item.id
                                            ? {
                                                ...i,
                                                weight: parseWeight(
                                                  e.target.value,
                                                ),
                                              }
                                            : i,
                                        ),
                                      )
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
                                      setEditableInventory(
                                        editableInventory.map((i) =>
                                          i.id === item.id
                                            ? {
                                                ...i,
                                                price: parsePrice(
                                                  e.target.value,
                                                ),
                                              }
                                            : i,
                                        ),
                                      )
                                    }
                                    className="h-8 text-sm"
                                  />
                                </div>
                                <div className="col-span-3 flex items-center justify-end gap-1">
                                  <Checkbox
                                    checked={readStatus(item) === 'lost'}
                                    aria-label={t('dh1.inventoryLost')}
                                    onCheckedChange={(checked) =>
                                      setEditableInventory(
                                        editableInventory.map((i) =>
                                          i.id === item.id
                                            ? {
                                                ...i,
                                                status: checked
                                                  ? 'lost'
                                                  : 'default',
                                              }
                                            : i,
                                        ),
                                      )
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
                                          size="icon"
                                          className="h-7 w-7 shrink-0"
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
                                            setEditableInventory(
                                              editableInventory.map((i) =>
                                                i.id === item.id
                                                  ? {
                                                      ...i,
                                                      notes: e.target.value,
                                                    }
                                                  : i,
                                              ),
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
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 shrink-0"
                                    onClick={() =>
                                      setEditableInventory(
                                        editableInventory.filter(
                                          (i) => i.id !== item.id,
                                        ),
                                      )
                                    }
                                  >
                                    <Trash2 className="text-destructive h-4 w-4" />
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
                        {/* Ярлык встаёт над названием: слева в строке —
                            ячейка ручки и чекбокс «потеряно». */}
                        <span className="pl-[52px]">{t('common.items')}</span>
                        <span className="text-right">
                          {t('common.quantity')}
                        </span>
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
                                        aria-label={t('dh1.inventoryLost')}
                                        title={t('dh1.inventoryLost')}
                                        onCheckedChange={(checked) =>
                                          updateCharacter(character.id, {
                                            inventory: (
                                              character.inventory ?? []
                                            ).map((i) =>
                                              i.id === item.id
                                                ? {
                                                    ...i,
                                                    status: checked
                                                      ? 'lost'
                                                      : 'default',
                                                  }
                                                : i,
                                            ),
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
                                                item.notes
                                                  ? 'secondary'
                                                  : 'ghost'
                                              }
                                              size="icon"
                                              className="h-6 w-6 shrink-0"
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
                                                updateCharacter(character.id, {
                                                  inventory: (
                                                    character.inventory ?? []
                                                  ).map((i) =>
                                                    i.id === item.id
                                                      ? {
                                                          ...i,
                                                          notes: e.target.value,
                                                        }
                                                      : i,
                                                  ),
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
                                      <span>
                                        {formatPrice(readPrice(item))}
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
                    labels={{
                      total: t('dh1.totalCarriedWeight'),
                      carry: t('dh1.carryWeight'),
                      lift: t('dh1.liftWeight'),
                      push: t('dh1.pushWeight'),
                      encumbered: t('dh1.encumbered'),
                      capped: t('dh1.carryCapped'),
                      notes: t('dh1.carryNotes'),
                      hint: t('dh1.carryHint'),
                      unit: t('dh1.carryUnit'),
                    }}
                    encumbered={carryEncumbered}
                    capped={carryValues.capped}
                    notes={character.carry?.notes ?? ''}
                    notesEditing={isInventoryEditing}
                    onNotesBlur={(value) =>
                      updateCharacter(character.id, {
                        carry: { ...character.carry, notes: value },
                      })
                    }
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
  },
);

EquipmentInventorySection.displayName = 'EquipmentInventorySection';
