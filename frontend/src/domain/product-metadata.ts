/** Literal optional product facts are independent of stock and replenishment revisions. */
import {revisionValue} from './administration';
import type {Revision} from './administration';

export const MAX_PRODUCT_BRAND_CODEPOINTS = 160;
export const MAX_PRODUCT_DESCRIPTION_CODEPOINTS = 1000;
export type MetadataRevision = Revision | '0';
export interface ProductMetadata {
  readonly productId: string;
  readonly productName: string;
  readonly mayManage: boolean;
  readonly brand: string;
  readonly description: string;
  readonly revision: MetadataRevision;
}
export interface ProductMetadataChanges {
  readonly brand?: string;
  readonly description?: string;
}
export interface ProductMetadataCommand {
  readonly action: 'inventory.update-product-metadata';
  readonly product_id: string;
  readonly expected_revision: MetadataRevision;
  readonly changes: ProductMetadataChanges;
}

export function productBrandCharacters(value: unknown): string {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value))
    throw new Error('invalid_product_brand');
  return value;
}

export function productDescriptionCharacters(value: unknown): string {
  if (typeof value !== 'string' || !value.isWellFormed()
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value))
    throw new Error('invalid_product_description');
  return value;
}

export function productBrand(value: unknown): string {
  const text = productBrandCharacters(value);
  if (Array.from(text).length > MAX_PRODUCT_BRAND_CODEPOINTS) throw new Error('invalid_product_brand');
  return text;
}

export function productDescription(value: unknown): string {
  const text = productDescriptionCharacters(value);
  if (Array.from(text).length > MAX_PRODUCT_DESCRIPTION_CODEPOINTS) throw new Error('invalid_product_description');
  return text;
}

export function metadataRevision(value: unknown): MetadataRevision {
  return value === '0' ? value : revisionValue(value);
}

export function metadataChanges(value: unknown): ProductMetadataChanges {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_product_metadata_changes');
  const row = value as Record<string, unknown>, keys = Object.keys(row);
  if (keys.length === 0 || keys.some(key => !['brand', 'description'].includes(key)))
    throw new Error('invalid_product_metadata_changes');
  return {...(Object.hasOwn(row, 'brand') ? {brand:productBrand(row.brand)} : {}),
    ...(Object.hasOwn(row, 'description') ? {description:productDescription(row.description)} : {})};
}
