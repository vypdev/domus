import type {Revision} from './administration';

export const MAX_SHOPPING_LIST_LABEL_CODEPOINTS = 160;

export interface NamedShoppingList {
  readonly id: string;
  readonly label: string;
  readonly revision: Revision;
  readonly createdAt: string;
  readonly isDefault: boolean;
}

export interface ShoppingListCatalog {
  readonly defaultList: NamedShoppingList;
  readonly lists: readonly NamedShoppingList[];
  readonly mayManage: boolean;
  readonly cursor: string | null;
}

export function shoppingListLabel(value: unknown): string {
  if (typeof value !== 'string' || Array.from(value).length > MAX_SHOPPING_LIST_LABEL_CODEPOINTS
      || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value) || !/[^\p{White_Space}]/u.test(value))
    throw new Error('invalid_shopping_list_label');
  return value;
}
