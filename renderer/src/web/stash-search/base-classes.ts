import { VENDOR_CLASSES, type VendorOption } from './vendor-regex';

export const BASE_CLASSES: VendorOption[] = [
  ...VENDOR_CLASSES.flatMap((group) => group.options),
  { id: 'jewels', en: 'Jewels', pt: 'Joias', pattern: 's: je', ptPattern: 'm: jo' },
  { id: 'lflasks', en: 'Life Flasks', pt: 'Frascos de Vida', pattern: 's: life f', ptPattern: 'm: frascos de v' },
  { id: 'mflasks', en: 'Mana Flasks', pt: 'Frascos de Mana', pattern: 's: mana f', ptPattern: 'm: frascos de m' },
  { id: 'charms', en: 'Charms', pt: 'Patuás', pattern: 's: char', ptPattern: 'm: patu' },
];
