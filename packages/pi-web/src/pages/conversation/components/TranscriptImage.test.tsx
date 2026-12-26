import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { TranscriptImageBlock } from "./TranscriptImage";

afterEach(cleanup);

test("renders supported image data as a downloadable thumbnail", () => {
	render(() => (
		<TranscriptImageBlock
			alt="Attachment"
			label="Open attached image"
			filename="attachment"
			block={{ type: "image", mimeType: "image/png", data: "YXBwbGU=" }}
		/>
	));
	expect(screen.getByRole("img", { name: "Attachment" })).toHaveAttribute(
		"src",
		"data:image/png;base64,YXBwbGU=",
	);
	expect(
		screen.getByRole("link", { name: "Open attached image" }),
	).toHaveAttribute("download", "attachment");
});

test("does not render unsupported image data as a thumbnail", () => {
	render(() => (
		<TranscriptImageBlock
			alt="Attachment"
			label="Open attached image"
			filename="attachment"
			block={{ type: "image", mimeType: "image/svg+xml", data: "ignored" }}
		/>
	));
	expect(screen.getByText("Image preview unavailable.")).toBeInTheDocument();
	expect(screen.queryByRole("img")).not.toBeInTheDocument();
});
