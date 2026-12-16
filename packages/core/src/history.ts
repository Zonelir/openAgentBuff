export interface PromptHistorySnapshot {
  entries: string[];
  index: number;
}

/**
 * UI-facing undo/redo stack. Applying an optimization is a local state change:
 * no model call is needed to undo or redo.
 */
export class PromptHistory {
  private entries: string[];
  private index: number;
  private version = 0;

  get revision(): number { return this.version; }

  applyIfCurrent(revision: number, value: string): boolean {
    if (revision !== this.version) return false;
    this.set(value);
    return true;
  }

  constructor(initial = '') {
    this.entries = [initial];
    this.index = 0;
  }

  get value(): string {
    return this.entries[this.index] ?? '';
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1;
  }

  get size(): number {
    return this.entries.length;
  }

  set(value: string): void {
    if (value === this.value) return;
    this.version++;
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push(value);
    this.index = this.entries.length - 1;
  }

  apply(value: string): void {
    this.set(value);
  }

  undo(): string | undefined {
    if (!this.canUndo) return undefined;
    this.version++;
    this.index -= 1;
    return this.value;
  }

  redo(): string | undefined {
    if (!this.canRedo) return undefined;
    this.version++;
    this.index += 1;
    return this.value;
  }

  snapshot(): PromptHistorySnapshot {
    return { entries: [...this.entries], index: this.index };
  }

  restore(snapshot: PromptHistorySnapshot): void {
    if (!snapshot.entries.length) throw new Error('Cannot restore an empty history snapshot.');
    if (!Number.isInteger(snapshot.index) || snapshot.index < 0 || snapshot.index >= snapshot.entries.length) {
      throw new Error('History snapshot index is out of range.');
    }
    this.version++;
    this.entries = [...snapshot.entries];
    this.index = snapshot.index;
  }
}
