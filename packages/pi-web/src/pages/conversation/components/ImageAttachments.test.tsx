import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, test as base, expect, vi } from "vitest";
import { mockPreviewUrls } from "../../../test-utils/preview-urls";
import ImageAttachments from "./ImageAttachments";

const image = (name: string) =>
	new File(["preview"], name, { type: "image/png" });

const test = base.extend(
	"previewUrls",
	{ auto: true },
	// biome-ignore lint/correctness/noEmptyPattern: Vitest requires a destructured fixture context.
	async ({}, { onCleanup }) => {
		onCleanup(() => {
			vi.unstubAllGlobals();
		});
		return mockPreviewUrls();
	},
);

afterEach(cleanup);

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

test("opens the picker and previews the selected images", async ({
	onTestFinished,
}) => {
	const { onAdd } = renderAttachments();
	const picker = screen.getByLabelText("Choose images");
	const open = vi.spyOn(picker, "click");
	onTestFinished(() => {
		open.mockRestore();
	});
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

test("removes only the selected image and releases its preview URL", async ({
	previewUrls,
}) => {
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
	expect(previewUrls.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(
		"blob:remove.png",
	);
});
