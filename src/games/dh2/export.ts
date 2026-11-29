import type { GameExportConfig } from '../types';
import { carryFromCharacter } from './carry';
import { movementFromCharacter } from './movement';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH EXPORT ───────────────────────────────────────────────────
 * JSON-поля Dark Heresy 2-й редакции: только её поле усталости
 * (`fatigue2nd`) и её состав характеристик.
 */
export function buildDh2PortableJson(
  character: DH2Character,
  config: GameExportConfig,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  if (config.includeBasicInfo) {
    Object.assign(result, {
      name: character.name,
      characterClass: character.characterClass,
      homeWorld: character.homeWorld,
      background: character.background,
      role: character.role,
      divination: character.divination,
      divinationText: character.divinationText,
      divinationEffectText: character.divinationEffectText,
      gender: character.gender,
      height: character.height,
      weight: character.weight,
      age: character.age,
      skinColor: character.skinColor,
      hairColor: character.hairColor,
      eyeColor: character.eyeColor,
    });
  }

  if (config.includeStats) {
    result.aptitudes = character.aptitudes;
    result.startingChoices = character.startingChoices;
    result.eliteAdvances = character.eliteAdvances;
    result.psy = character.psy;
    result.stats = character.stats;
    result.statNotes = character.statNotes;
    result.statUpgrades = character.statUpgrades;
  }

  if (config.includeCombat) {
    const fatigue = character.fatigue2nd;
    Object.assign(result, {
      wounds: character.wounds,
      fatePoints: character.fatePoints,
      insanityPoints: character.insanityPoints,
      corruptionPoints: character.corruptionPoints,
      fatigue2nd: fatigue,
      criticalConditions: character.criticalConditions,
      customResources: character.customResources,
      movement: movementFromCharacter(character),
      skills: character.skills,
      talents: character.talents,
      conditions: character.conditions,
    });
  }

  if (config.includeEquipment) {
    result.equipment = character.equipment;
    result.carry = { ...character.carry, ...carryFromCharacter(character) };
  }
  if (config.includeInventory) {
    result.inventory = character.inventory;
  }

  if (config.includeNarrative) {
    result.backstory = character.backstory;
    result.notes = character.notes;
    result.noteTabs = character.noteTabs;
  }

  if (config.includeProgression) {
    Object.assign(result, {
      experience: character.experience,
      totalExpSpent: character.totalExpSpent,
      experienceLog: character.experienceLog,
    });
  }

  if (config.includeQuestLog) result.questLog = character.questLog;
  if (config.includeCustomHouseRules) {
    result.customHouseRules = character.customHouseRules;
  }

  return result;
}
