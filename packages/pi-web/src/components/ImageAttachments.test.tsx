import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ImageAttachments from "./ImageAttachments";

const createObjectURL = vi.fn((file: File) => `blob:${file.name}`);
const revokeObjectURL = vi.fn();
const image = (name: string) =>
	new File(["preview"], name, { type: "image/png" });

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal(
		"URL",
		class extends URL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		},
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderAttachments(initial: File[] = []) {
	const onAdd = vi.fn<(files: File[]) => void>();
	const onRemove = vi.fn<(index: number) => void>();
	render(() => {
		const [files, setFiles] = createSignal(initial);
		onAdd.mockImplementation((selected) =>
			setFiles((current) => [...current, ...selected]),
		);
		onRemove.mockImplementation((idx) =>
			setFiles((current) => current.filter((_, i) => i !== idx)),
		);
		return (
			<ImageAttachments
				connected
				working={false}
				enabled
				images={files()}
				onAdd={onAdd}
				onRemove={onRemove}
			/>
		);
	});
	return { onAdd, onRemove };
}

test("opens the picker and previews the selected images", async () => {
	const { onAdd } = renderAttachments();
	const picker = screen.getByLabelText("Choose images");
	const open = vi.spyOn(picker, "click");
	fireEvent.click(screen.getByRole("button", { name: "Attach images" }));
	expect(open).toHaveBeenCalledOnce();
	const files = [image("first.png"), image("second.png")];
	fireEvent.change(picker, { target: { files } });
	expect(onAdd).toHaveBeenCalledExactlyOnceWith(files);
	expect(await screen.findByRole("img", { name: "first.png" })).toHaveAttribute(
		"src",
		"blob:first.png",
	);
	expect(screen.getByRole("img", { name: "second.png" })).toHaveAttribute(
		"src",
		"blob:second.png",
	);
});

test("removes only the selected image and releases its preview URL", async () => {
	const { onRemove } = renderAttachments([
		image("keep.png"),
		image("remove.png"),
	]);
	fireEvent.click(screen.getByRole("button", { name: "Remove remove.png" }));
	expect(onRemove).toHaveBeenCalledExactlyOnceWith(1);
	await waitFor(() =>
		expect(
			screen.queryByRole("img", { name: "remove.png" }),
		).not.toBeInTheDocument(),
	);
	expect(screen.getByRole("img", { name: "keep.png" })).toBeInTheDocument();
	expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:remove.png");
});
