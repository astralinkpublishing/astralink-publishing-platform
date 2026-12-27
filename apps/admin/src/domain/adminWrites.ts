// One queue per authenticated workspace. Later diffs depend on earlier commits and known IDs.
export class AdminWrites {
  private tail: Promise<void> = Promise.resolve();
  failed = false;

  enqueue(current: () => boolean, write: () => Promise<void>): Promise<void> {
    const result = this.tail.then(async () => {
      if (!current()) throw new Error('The signed-in account changed.');
      if (this.failed) throw new Error('Reload the workspace before saving more changes.');
      try {
        await write();
      } catch (error) {
        this.failed = true;
        throw error;
      }
      if (!current()) throw new Error('The signed-in account changed.');
    });
    this.tail = result.catch(() => {});
    return result;
  }
}
