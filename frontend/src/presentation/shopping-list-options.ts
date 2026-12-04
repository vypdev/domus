import type {NamedShoppingList, ShoppingListCatalog} from '../domain/shopping-lists';
import {inventoryMessage} from './inventory-messages';
import type {Language} from './messages';

export function shoppingListOptions(catalog: ShoppingListCatalog, current: NamedShoppingList | null | undefined,
  language: Language) {
  const lists = new Map(catalog.lists.map(list => [list.id, list]));
  lists.set(catalog.defaultList.id, catalog.defaultList);
  if (current) lists.set(current.id, current);
  return [...lists.values()].map(list => ({value:list.id,
    label:inventoryMessage(list.isDefault ? 'shoppingDefaultList' : 'shoppingNamedList', language) + ' · ' + list.label}));
}
