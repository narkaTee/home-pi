import { fireEvent, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test } from "vitest";
import { cleanUpWebTests, renderApp } from "../../test-utils/render-app";

cleanUpWebTests();

test("opens a watched session in another profile and renders the reply to its prompt", async () => {
	const { sockets } = renderApp();
	await screen.findByRole("button", { name: "New session" });
	fireEvent.change(screen.getByLabelText("Profile"), {
		target: { value: "test" },
	});
	const [socket] = sockets;
	await waitFor(() =>
		expect(socket.commands).toContainEqual(
			expect.objectContaining({ op: "watch", profileId: "test" }),
		),
	);
	await waitFor(() => expect(screen.getByLabelText("Profile")).toBeEnabled());
	socket.event("session_created", "test", "external-id");
	fireEvent.click(await screen.findByRole("button", { name: "external-id" }));
	await screen.findByText("Saved history");
	fireEvent.input(screen.getByLabelText("Prompt"), { target: { value: "Hi" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await waitFor(() =>
		expect(socket.commands).toContainEqual(
			expect.objectContaining({
				op: "turn",
				profileId: "test",
				sessionId: "external-id",
				text: "Hi",
			}),
		),
	);
	socket.event("session_event", "test", "external-id", {
		type: "message_end",
		message: { role: "assistant", content: "Hello from Pi" },
	});
	expect(await screen.findByText("Hello from Pi")).toBeInTheDocument();
});

test("generates an image and opens its read-only history without starting a chat", async () => {
	const { sockets } = renderApp("#/", {
		capabilities: {
			test: {
				status: "ready",
				capabilities: { chat: false, generateImage: true, imageInput: false },
			},
		},
	});
	await screen.findByRole("button", { name: "New session" });
	fireEvent.change(screen.getByLabelText("Profile"), {
		target: { value: "test" },
	});
	const instructions = await screen.findByLabelText("Image instructions");
	fireEvent.input(instructions, { target: { value: "Draw an apple" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Generate image" }));
	expect(
		await screen.findByRole("img", { name: "Attachment" }),
	).toBeInTheDocument();
	expect(
		screen.getByText("Image task history is view only."),
	).toBeInTheDocument();
	expect(
		sockets[0].commands.filter(({ op }) =>
			["create", "turn", "generate_image"].includes(op),
		),
	).toEqual([
		expect.objectContaining({
			op: "generate_image",
			profileId: "test",
			text: "Draw an apple",
		}),
	]);
});

test("selects the first available profile when there is no default profile", async () => {
	const { sockets } = renderApp("#/", {
		profiles: [
			{ id: "conversation", name: "Conversation" },
			{ id: "ai-task", name: "AI Task" },
		],
	});
	await waitFor(() =>
		expect(screen.getByLabelText("Profile")).toHaveValue("conversation"),
	);
	await waitFor(() =>
		expect(sockets[0].commands).toContainEqual(
			expect.objectContaining({ op: "watch", profileId: "conversation" }),
		),
	);
});
