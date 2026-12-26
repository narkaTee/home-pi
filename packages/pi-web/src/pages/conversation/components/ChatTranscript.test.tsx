import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test } from "vitest";
import type { Message } from "../../../session-client";
import ChatTranscript from "./ChatTranscript";
import styles from "./TranscriptActivity.module.css";

afterEach(cleanup);

test("renders chat text and attachments, but hides system messages", () => {
	render(() => (
		<ChatTranscript
			messages={[
				{ role: "system", content: "Private instructions" },
				{
					role: "user",
					content: [
						{ type: "text", text: "What fruit is this?" },
						{ type: "image", mimeType: "image/png", data: "YXBwbGU=" },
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
});

test("attaches a matched generated image to its tool call", () => {
	render(() => (
		<ChatTranscript
			messages={[
				{
					role: "assistant",
					content: [
						{
							type: "toolCall",
							id: "image-call",
							name: "home_pi_generate_image",
							arguments: { prompt: "Fruit" },
						},
					],
				},
				{
					toolCallId: "image-call",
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
	const row = screen
		.getByText("home_pi_generate_image", { selector: "summary code" })
		.closest(`.${styles.toolCallBlock}`);
	expect(row).toContainElement(
		screen.getByRole("img", { name: "Generated result" }),
	);
	expect(screen.getAllByRole("img", { name: "Generated result" })).toHaveLength(
		1,
	);
	expect(
		screen.queryByText("See the tool result in the transcript."),
	).not.toBeInTheDocument();
});

test("replaces a partial response with its final message", () => {
	const [messages, setMessages] = createSignal<Message[]>([]);
	const [partial, setPartial] = createSignal<Message | undefined>({
		role: "assistant",
		content: "Partial",
	});
	render(() => (
		<ChatTranscript messages={messages()} partial={partial()} tools={{}} />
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
			<ChatTranscript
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

test("thinking and tool calls share the transcript activity row layout", () => {
	const { container } = render(() => (
		<ChatTranscript
			tools={{}}
			messages={[
				{
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "" },
						{ type: "toolCall", name: "Lookup", arguments: { query: "test" } },
						{ type: "thinking", thinking: "A summary" },
					],
				},
			]}
		/>
	));
	const rows = Array.from(container.querySelectorAll(`.${styles.activityRow}`));
	expect(rows.map((row) => row.tagName)).toEqual(["P", "SUMMARY", "SUMMARY"]);
	expect(
		rows.every((row) =>
			row.firstElementChild?.classList.contains(styles.activityIcon),
		),
	).toBe(true);
});

test("matches saved results by call ID and keeps unmatched output visible", () => {
	const [messages, setMessages] = createSignal<Message[]>([
		{
			role: "assistant",
			content: [
				{
					type: "toolCall",
					id: "first",
					name: "Lookup",
					arguments: { query: "temperature" },
				},
				{
					type: "toolCall",
					id: "second",
					name: "Lookup",
					arguments: { query: "humidity" },
				},
			],
		},
	]);
	render(() => <ChatTranscript messages={messages()} tools={{}} />);
	expect(screen.getAllByText("No output available.")).toHaveLength(2);
	setMessages((items) => [
		...items,
		{
			role: "toolResult",
			toolCallId: "second",
			toolName: "Lookup",
			content: [{ type: "text", text: '{"humidity":54}' }],
		},
		{
			role: "toolResult",
			toolCallId: "first",
			toolName: "Lookup",
			content: [{ type: "text", text: '{"temperature":15.6}' }],
		},
		{
			role: "toolResult",
			toolCallId: "unknown",
			toolName: "Lookup",
			content: "Unmatched output",
		},
	]);
	flush();
	const rows = screen
		.getAllByText("Lookup", { selector: "summary code" })
		.map((label) => label.closest("details"));
	expect(rows[0]?.querySelectorAll("pre")[0]).toHaveTextContent(
		'"query": "temperature"',
	);
	expect(rows[0]?.querySelectorAll("pre")[1]).toHaveTextContent(
		'"temperature": 15.6',
	);
	expect(rows[1]?.querySelectorAll("pre")[0]).toHaveTextContent(
		'"query": "humidity"',
	);
	expect(rows[1]?.querySelectorAll("pre")[1]).toHaveTextContent(
		'"humidity": 54',
	);
	expect(screen.getByText("Unmatched output")).toBeInTheDocument();
	expect(screen.getAllByText(/"humidity": 54/)).toHaveLength(1);
});

test("keeps a saved generated image visible without its original call", () => {
	render(() => (
		<ChatTranscript
			messages={[
				{
					role: "toolResult",
					toolName: "home_pi_generate_image",
					toolCallId: "missing",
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
});
