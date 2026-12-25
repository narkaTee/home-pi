import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test } from "vitest";
import type { Message } from "../../../session-client";
import Transcript from "./Transcript";

afterEach(cleanup);

test("renders text and supported attachments, but hides system messages", () => {
	render(() => (
		<Transcript
			messages={[
				{ role: "system", content: "Private instructions" },
				{
					role: "user",
					content: [
						{ type: "text", text: "What fruit is this?" },
						{ type: "image", mimeType: "image/png", data: "YXBwbGU=" },
						{ type: "image", mimeType: "image/svg+xml", data: "ignored" },
					],
				},
			]}
			tools={{}}
		/>
	));
	expect(screen.queryByText("Private instructions")).not.toBeInTheDocument();
	expect(screen.getByText("What fruit is this?")).toBeInTheDocument();
	expect(screen.getByRole("img", { name: "Attachment" })).toHaveAttribute(
		"src",
		"data:image/png;base64,YXBwbGU=",
	);
	expect(screen.getByText("Image preview unavailable.")).toBeInTheDocument();
});

test("shows a generated image from its saved reference", () => {
	render(() => (
		<Transcript
			messages={[
				{
					role: "toolResult",
					toolName: "home_pi_generate_image",
					details: { imageId: "saved-id" },
					content: [{ type: "text", text: '{"imageId":"saved-id"}' }],
				},
			]}
			tools={{}}
			imageUrl={(id) => `/images/${id}`}
		/>
	));
	expect(screen.getByRole("img", { name: "Generated result" })).toHaveAttribute(
		"src",
		"/images/saved-id",
	);
	expect(
		screen.getByRole("link", { name: "Open generated image" }),
	).toHaveAttribute("href", "/images/saved-id");
	expect(screen.queryByText('{"imageId":"saved-id"}')).not.toBeInTheDocument();
});

test("replaces a partial response with its final message", () => {
	const [messages, setMessages] = createSignal<Message[]>([]);
	const [partial, setPartial] = createSignal<Message | undefined>({
		role: "assistant",
		content: "Partial",
	});
	render(() => (
		<Transcript messages={messages()} partial={partial()} tools={{}} />
	));
	expect(screen.getByText("Partial")).toBeInTheDocument();
	setMessages([{ role: "assistant", content: "Complete" }]);
	setPartial(undefined);
	flush();
	expect(screen.queryByText("Partial")).not.toBeInTheDocument();
	expect(screen.getByText("Complete")).toBeInTheDocument();
});

test.for(["running", "completed", "failed"] as const)(
	"labels $0 tool activity",
	(status) => {
		render(() => (
			<Transcript
				messages={[]}
				tools={{
					lookup: {
						id: "lookup",
						name: "Search",
						status,
						args: { query: "fruit" },
					},
				}}
			/>
		));
		expect(screen.getByText(`Search (${status})`)).toBeInTheDocument();
	},
);
