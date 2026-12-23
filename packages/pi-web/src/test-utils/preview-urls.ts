import { vi } from "vitest";

export function mockPreviewUrls() {
	const createObjectURL = vi.fn((file: File) => `blob:${file.name}`);
	const revokeObjectURL = vi.fn();
	vi.stubGlobal(
		"URL",
		class extends URL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		},
	);
	return { createObjectURL, revokeObjectURL };
}
