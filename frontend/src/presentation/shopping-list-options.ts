import {directive, Directive} from 'lit/directive.js';
import type {AttributePart} from 'lit/directive.js';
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

export const shoppingSelectorDisabled = directive(class extends Directive {
  private returnFocus = false;

  render(busy: boolean, stale: boolean): boolean {return busy || stale;}

  update(part: AttributePart, [busy, stale]: Parameters<this['render']>): boolean {
    const select = part.element as HTMLElementTagNameMap['vyp-ha-select'];
    if (stale) this.returnFocus = false;
    else if (busy && select.matches(':focus-within')) this.returnFocus = true;
    const disabled = this.render(busy, stale);
    if (!disabled && this.returnFocus) {
      // Another fetch can start in the same turn. Preserve focus only until the
      // control is available, and let focus that moved elsewhere take priority.
      requestAnimationFrame(() => {
        if (!this.returnFocus || select.disabled) return;
        this.returnFocus = false;
        const document = select.ownerDocument;
        if (document.hasFocus() && document.activeElement === document.body)
          select.focus({preventScroll:true});
      });
    }
    return disabled;
  }
});
