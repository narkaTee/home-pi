import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import ImageTranscript from "./ImageTranscript";

afterEach(cleanup);

const image = { type: "image", mimeType: "image/png", data: "YXBwbGU=" };

test("separates the saved prompt and reference image from the generated result", () => {
	render(() => (
		<ImageTranscript
			messages={[
				{ role: "system", content: "Hidden instructions" },
				{
					role: "user",
					content: [{ type: "text", text: "Draw an apple" }, image],
				},
				{ role: "Image result", content: [image] },
			]}
		/>
	));
	const prompt = within(screen.getByRole("region", { name: "Prompt" }));
	const result = within(screen.getByRole("region", { name: "Result" }));
	expect(prompt.getByText("Draw an apple")).toBeInTheDocument();
	expect(
		prompt.getByRole("img", { name: "Reference image" }),
	).toBeInTheDocument();
	expect(
		result.getByRole("img", { name: "Generated result" }),
	).toBeInTheDocument();
	expect(screen.queryByText("Hidden instructions")).not.toBeInTheDocument();
});

test("shows text results and handles an image task that has no result yet", () => {
	const { unmount } = render(() => (
		<ImageTranscript messages={[{ role: "user", content: "Draw an apple" }]} />
	));
	expect(screen.getByText("No result saved.")).toBeInTheDocument();
	unmount();
	render(() => (
		<ImageTranscript
			messages={[
				{
					role: "Image result",
					content: [{ type: "text", text: "Could not generate an image." }],
				},
			]}
		/>
	));
	expect(
		within(screen.getByRole("region", { name: "Result" })).getByText(
			"Could not generate an image.",
		),
	).toBeInTheDocument();
});
