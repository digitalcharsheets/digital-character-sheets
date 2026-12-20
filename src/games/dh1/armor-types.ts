/**
 * Типы брони DH1. Каноническое значение в данных — `Flak` (как в демо и
 * фикстурах); в сохранённых листах мог остаться `Flack` (значение прежнего
 * селекта). Оба варианта сводим к `Flak`, иначе селект не находит опцию, а
 * лист рисует сырую строку вместо перевода.
 */
export const ARMOR_TYPES = [
  'Primitive',
  'Advanced',
  'Flak',
  'Mesh',
  'Carapace',
  'Power',
  'Force',
];

const ARMOR_TYPE_ALIASES: Readonly<Record<string, string>> = { Flack: 'Flak' };

export function normalizeArmorType(type: string | null | undefined): string {
  if (!type) return '';
  return ARMOR_TYPE_ALIASES[type] ?? type;
}
