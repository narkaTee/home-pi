export class ProfileBusyError extends Error {
	constructor() {
		super("PROFILE_BUSY");
	}
}

/** Coordinates operations without owning sessions, credentials, or profile files. */
export class ProfileActivity {
	private readonly activeSessions = new Map<string, number>();
	private readonly packageChanges = new Set<string>();
	private readonly deletions = new Set<string>();

	constructor(private readonly sharedWorkspace = false) {}

	isDeleting(id: string) {
		return this.deletions.has(id);
	}

	beginSession(id: string): () => void {
		if (
			this.isDeleting(id) ||
			this.packageChanges.has(id) ||
			(this.sharedWorkspace && this.packageChanges.size)
		) {
			throw new ProfileBusyError();
		}
		this.activeSessions.set(id, (this.activeSessions.get(id) ?? 0) + 1);
		return this.releaseOnce(() => {
			const count = (this.activeSessions.get(id) ?? 1) - 1;
			if (count) this.activeSessions.set(id, count);
			else this.activeSessions.delete(id);
		});
	}

	beginPackageChange(id: string): () => void {
		if (
			this.isBusy(id) ||
			(this.sharedWorkspace &&
				(this.activeSessions.size || this.packageChanges.size))
		) {
			throw new ProfileBusyError();
		}
		this.packageChanges.add(id);
		return this.releaseOnce(() => this.packageChanges.delete(id));
	}

	beginDeletion(id: string): () => void {
		if (this.isBusy(id)) throw new ProfileBusyError();
		this.deletions.add(id);
		return this.releaseOnce(() => this.deletions.delete(id));
	}

	private isBusy(id: string) {
		return (
			this.isDeleting(id) ||
			this.packageChanges.has(id) ||
			this.activeSessions.has(id)
		);
	}

	private releaseOnce(release: () => void) {
		let released = false;
		return () => {
			if (released) return;
			released = true;
			release();
		};
	}
}
