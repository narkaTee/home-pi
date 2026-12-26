import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import ImageViewer from "./ImageViewer";
import TranscriptImage from "./TranscriptImage";

afterEach(cleanup);

test("opens the selected image, provides its download, and restores focus on close", () => {
	const { container } = render(() => (
		<ImageViewer>
			{(openPreview) => (
				<TranscriptImage
					url="/image.png"
					alt="Generated result"
					label="Open generated image"
					filename="result.png"
					openPreview={openPreview}
				/>
			)}
		</ImageViewer>
	));
	const dialog = container.querySelector("dialog");
	if (!dialog) throw new Error("Missing preview dialog");
	dialog.showModal = vi.fn(() => dialog.setAttribute("open", ""));
	dialog.close = vi.fn(() => {
		dialog.removeAttribute("open");
		fireEvent(dialog, new Event("close"));
	});
	const trigger = screen.getByRole("link", { name: "Open generated image" });
	fireEvent.click(trigger);
	flush();
	expect(dialog).toHaveAttribute("open");
	expect(
		within(dialog).getByRole("img", { name: "Generated result" }),
	).toHaveAttribute("src", "/image.png");
	expect(
		within(dialog).getByRole("link", { name: "Download image" }),
	).toHaveAttribute("download", "result.png");
	fireEvent.click(
		within(dialog).getByRole("button", { name: "Close preview" }),
	);
	expect(dialog).not.toHaveAttribute("open");
	expect(trigger).toHaveFocus();
});
