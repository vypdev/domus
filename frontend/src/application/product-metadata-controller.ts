/** Scoped form state prepares commands; Inventory remains the sole write/recovery owner. */
import type {InventoryResult, InventoryState, ProductMetadataReadState} from './inventory-controller';
import {productBrand, productDescription} from '../domain/product-metadata';
import type {ProductMetadata, ProductMetadataCommand, ProductMetadataChanges} from '../domain/product-metadata';

export interface ProductMetadataDraft {
  readonly baseline: ProductMetadata;
  readonly brand: string;
  readonly description: string;
  readonly epoch: number;
  readonly conflict: boolean;
  readonly error: 'brand' | 'description' | null;
  readonly submission: Readonly<{epoch: number; command: ProductMetadataCommand}> | null;
  readonly confirmedEpoch: number | null;
  readonly confirmedRead: ProductMetadataReadState | null;
}

function fresh(current: ProductMetadata): ProductMetadataDraft {
  return {baseline:current, brand:current.brand, description:current.description, epoch:0,
    conflict:false, error:null, submission:null, confirmedEpoch:null, confirmedRead:null};
}

function equalChanges(a: ProductMetadataChanges, b: ProductMetadataChanges): boolean {
  return JSON.stringify([Object.hasOwn(a, 'brand'), a.brand, Object.hasOwn(a, 'description'), a.description])
    === JSON.stringify([Object.hasOwn(b, 'brand'), b.brand, Object.hasOwn(b, 'description'), b.description]);
}

function changed(draft: ProductMetadataDraft): boolean {
  return draft.brand !== draft.baseline.brand || draft.description !== draft.baseline.description;
}

export class ProductMetadataController {
  private scope: string | null = null;
  private view: InventoryState | null = null;
  private drafts = new Map<string, ProductMetadataDraft>();
  private lastResult: InventoryResult | null = null;
  private review: {product: string; epoch: number} | null = null;

  get draft(): ProductMetadataDraft | null {
    const selected = this.view?.metadata?.productId;
    return selected ? this.drafts.get(selected) ?? null : null;
  }

  get dirty(): boolean {return this.draft !== null && changed(this.draft);}

  get editable(): boolean {
    const view = this.view, current = view?.metadata?.current;
    return current != null && current.mayManage && view!.report?.mayManage === true
      && !view!.scope.readOnly && view!.accessDenied !== true;
  }

  get canEditDraft(): boolean {
    const view = this.view;
    return this.draft !== null && view !== null && view.report?.mayManage === true
      && !view.scope.readOnly && view.accessDenied !== true
      && (view.metadata?.current == null || view.metadata.current.mayManage);
  }

  get canSave(): boolean {
    return this.editable && this.dirty && this.draft?.conflict === false
      && this.view?.busy === false && this.view.pending === false;
  }

  bind(view: InventoryState | null): void {
    const key = view?.scope.key ?? null;
    if (this.scope !== key || view?.accessDenied === true) {
      this.drafts.clear(); this.review = null; this.lastResult = null;
    }
    this.scope = key;
    this.view = view;
    if (view === null || view.accessDenied) return;
    if (view.result !== this.lastResult) {
      this.lastResult = view.result;
      this.acceptResult(view.result);
    }
    const selected = view.metadata;
    if (!selected) return;
    if (selected.unavailable) this.review = null;
    const current = selected.current;
    if (current === null) return;
    const draft = this.drafts.get(current.productId);
    if (!draft || (draft.confirmedEpoch === draft.epoch && selected !== draft.confirmedRead)) {
      this.drafts.set(current.productId, fresh(current));
    } else if (this.review?.product === current.productId && this.review.epoch === draft.epoch) {
      this.drafts.set(current.productId, {...fresh(current), epoch:draft.epoch,
        brand:draft.brand === draft.baseline.brand ? current.brand : draft.brand,
        description:draft.description === draft.baseline.description ? current.description : draft.description});
      this.review = null;
    } else if (!changed(draft) && draft.submission === null && !draft.conflict) {
      this.drafts.set(current.productId, fresh(current));
    } else if (current.revision !== draft.baseline.revision
        || current.brand !== draft.baseline.brand || current.description !== draft.baseline.description) {
      this.drafts.set(current.productId, {...draft, conflict:true});
    }
  }

  edit(field: 'brand' | 'description', value: string): void {
    const draft = this.draft;
    if (draft === null || !this.canEditDraft) return;
    this.review = null;
    this.drafts.set(draft.baseline.productId, {...draft, [field]:value,
      epoch:draft.epoch + 1, error:null, confirmedEpoch:null, confirmedRead:null});
  }

  requestReview(): boolean {
    const draft = this.draft;
    if (draft === null || !this.editable || this.view?.busy || this.view?.pending) return false;
    this.review = {product:draft.baseline.productId, epoch:draft.epoch};
    return true;
  }

  prepare(): ProductMetadataCommand | null {
    const draft = this.draft;
    if (draft === null || !this.canSave) return null;
    try {productBrand(draft.brand);} catch {
      this.drafts.set(draft.baseline.productId, {...draft, error:'brand'}); return null;
    }
    try {productDescription(draft.description);} catch {
      this.drafts.set(draft.baseline.productId, {...draft, error:'description'}); return null;
    }
    const changes: ProductMetadataChanges = {
      ...(draft.brand === draft.baseline.brand ? {} : {brand:draft.brand}),
      ...(draft.description === draft.baseline.description ? {} : {description:draft.description}),
    };
    const command: ProductMetadataCommand = {action:'inventory.update-product-metadata',
      product_id:draft.baseline.productId, expected_revision:draft.baseline.revision, changes};
    this.drafts.set(draft.baseline.productId, {...draft, error:null,
      submission:{epoch:draft.epoch, command}, confirmedEpoch:null, confirmedRead:null});
    return command;
  }

  private acceptResult(result: InventoryResult | null): void {
    if (result === null) return;
    if (result.kind === 'rejected') {
      const command = result.command;
      if (command.action !== 'inventory.update-product-metadata') return;
      const draft = this.drafts.get(command.product_id), submission = draft?.submission;
      if (!draft || !submission || submission.command.expected_revision !== command.expected_revision
          || !equalChanges(submission.command.changes, command.changes)) return;
      this.drafts.set(command.product_id, {...draft, submission:null,
        conflict:draft.conflict || result.reason === 'revision_conflict',
        error:submission.epoch !== draft.epoch ? null : result.reason === 'invalid_product_brand'
          ? 'brand' : result.reason === 'invalid_product_description' ? 'description' : null});
      return;
    }
    const saved = result.metadataSaved;
    if (!saved) return;
    const draft = this.drafts.get(saved.productId), submission = draft?.submission;
    if (!draft || !submission || submission.command.expected_revision !== saved.expectedRevision
        || !equalChanges(submission.command.changes, saved.changes)) return;
    // A receipt is not a current read, especially after a historical restore.
    // Reset only after a fresh read and only while the submitted input still owns the draft.
    this.drafts.set(saved.productId, {...draft,
      confirmedEpoch:submission.epoch === draft.epoch ? draft.epoch : null,
      confirmedRead:this.view?.metadata ?? null});
  }
}
