import { fireEvent, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test } from "vitest";
import { profiles, reply } from "../../test-utils/app-api";
import { cleanUpWebTests, renderApp } from "../../test-utils/render-app";

cleanUpWebTests();

test("opens a watched session in another profile and renders the reply to its prompt", async () => {
	const { sockets } = renderApp();
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "New session" })).toBeEnabled(),
	);
	await screen.findByRole("option", { name: "Test profile" });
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
	fireEvent.input(screen.getByLabelText("Message"), {
		target: { value: "Hi" },
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send message" }));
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

test("New opens a blank conversation and only the first Send creates a session", async () => {
	const { sockets } = renderApp();
	const message = await screen.findByLabelText("Message");
	await waitFor(() => expect(message).toHaveFocus());
	const newButton = screen.getByRole("button", { name: "New session" });
	expect(
		screen.getByRole("heading", { name: "Start a new conversation" }),
	).toBeVisible();
	fireEvent.click(newButton);
	await waitFor(() => expect(message).toHaveFocus());

	const [socket] = sockets;
	socket.event("session_created", "default", "saved");
	fireEvent.click(await screen.findByRole("button", { name: "saved" }));
	await screen.findByText("Saved history");
	await waitFor(() => expect(newButton).toBeEnabled());
	fireEvent.input(screen.getByLabelText("Message"), {
		target: { value: "Old draft" },
	});
	fireEvent.click(newButton);
	const fresh = await screen.findByRole("heading", {
		name: "Start a new conversation",
	});
	expect(fresh).toBeVisible();
	const blankMessage = screen.getByLabelText("Message");
	expect(blankMessage).toHaveValue("");
	await waitFor(() => expect(blankMessage).toHaveFocus());
	expect(socket.commands.map(({ op }) => op)).toEqual([
		"watch",
		"attach",
		"detach",
	]);

	const resumeCreate = socket.pause("create");
	fireEvent.input(blankMessage, {
		target: { value: "Hello from a new session" },
	});
	flush();
	fireEvent.keyDown(blankMessage, { key: "Enter" });
	const transcript = await screen.findByRole("region", { name: "Transcript" });
	const heading = screen.getByRole("heading", {
		name: "Waiting for session ID…",
	});
	expect(transcript).toHaveTextContent("Hello from a new session");
	expect(transcript).toHaveFocus();
	expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
	await waitFor(() => expect(socket.commands.at(-1)?.op).toBe("create"));
	resumeCreate();
	await waitFor(() =>
		expect(socket.commands.at(-1)).toMatchObject({
			op: "turn",
			sessionId: "new-id",
			text: "Hello from a new session",
		}),
	);
	expect(socket.commands.map(({ op }) => op)).toEqual([
		"watch",
		"attach",
		"detach",
		"create",
		"attach",
		"turn",
	]);
	expect(transcript).toHaveTextContent("Hello from a new session");
	expect(await screen.findByRole("heading", { name: "new-id" })).toBe(heading);
	await waitFor(() => expect(screen.getByLabelText("Message")).toHaveFocus());
	socket.event("session_event", "default", "new-id", {
		type: "message_end",
		message: { role: "user", content: "Hello from a new session" },
	});
	flush();
	expect(screen.getByRole("region", { name: "Transcript" })).toBe(transcript);
	expect(
		within(transcript).getAllByText("Hello from a new session"),
	).toHaveLength(1);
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
	await screen.findByRole("option", { name: "Test profile" });
	fireEvent.change(screen.getByLabelText("Profile"), {
		target: { value: "test" },
	});
	const instructions = await screen.findByLabelText("Image prompt");
	fireEvent.input(instructions, { target: { value: "Draw an apple" } });
	flush();
	const resumeGeneration = sockets[0].pause("generate_image");
	fireEvent.click(screen.getByRole("button", { name: "Generate image" }));
	const transcript = await screen.findByRole("region", {
		name: "Image task transcript",
	});
	const heading = screen.getByRole("heading", {
		name: "Waiting for session ID…",
	});
	const badge = screen.getByText("Read only");
	expect(badge).toBeVisible();
	expect(
		screen.queryByRole("button", { name: "Delete session" }),
	).not.toBeInTheDocument();
	expect(transcript).toHaveTextContent("Draw an apple");
	const promptHeading = within(transcript).getByRole("heading", {
		name: "Prompt",
	});
	expect(promptHeading).toHaveFocus();
	expect(within(transcript).getByRole("status")).toHaveTextContent(
		"Generating image…",
	);
	expect(screen.queryByLabelText("Image prompt")).not.toBeInTheDocument();
	resumeGeneration();
	expect(
		await screen.findByRole("img", { name: "Generated result" }),
	).toBeInTheDocument();
	expect(screen.getByRole("heading", { name: "generated-id" })).toBe(heading);
	expect(screen.getByText("Read only")).toBe(badge);
	expect(promptHeading).toHaveFocus();
	expect(screen.getByRole("region", { name: "Image task transcript" })).toBe(
		transcript,
	);
	expect(transcript).toHaveTextContent("Draw an apple");
	expect(
		screen.queryByRole("region", { name: "Transcript" }),
	).not.toBeInTheDocument();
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

	const newImage = screen.getByRole("button", { name: "New image" });
	await waitFor(() => expect(newImage).toBeEnabled());
	fireEvent.click(newImage);
	const freshPrompt = await screen.findByLabelText("Image prompt");
	expect(
		screen.getByRole("heading", { name: "Create a new image" }),
	).toBeVisible();
	expect(freshPrompt).toHaveValue("");
	await waitFor(() => expect(freshPrompt).toHaveFocus());
	expect(
		sockets[0].commands.filter(({ op }) => op === "generate_image"),
	).toHaveLength(1);

	// The selected profile is still image-capable, but this saved session is chat.
	sockets[0].event("session_created", "test", "chat-history");
	fireEvent.click(await screen.findByRole("button", { name: "chat-history" }));
	expect(await screen.findByText("Saved history")).toBeInTheDocument();
	expect(
		screen.getByRole("region", { name: "Transcript" }),
	).toBeInTheDocument();
	expect(
		screen.queryByRole("region", { name: "Image task transcript" }),
	).not.toBeInTheDocument();
});

test("restores the image prompt after generation fails", async () => {
	const { sockets } = renderApp("#/", {
		capabilities: {
			default: {
				status: "ready",
				capabilities: { chat: false, generateImage: true, imageInput: false },
			},
		},
	});
	const prompt = await screen.findByLabelText("Image prompt");
	const [socket] = sockets;
	socket.imageError = "IMAGE_GENERATION_FAILED";
	const resume = socket.pause("generate_image");
	fireEvent.input(prompt, { target: { value: "Draw an apple" } });
	flush();
	fireEvent.keyDown(prompt, { key: "Enter" });
	await screen.findByRole("region", { name: "Image task transcript" });
	resume();
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"Pi could not generate an image.",
	);
	expect(await screen.findByLabelText("Image prompt")).toHaveValue(
		"Draw an apple",
	);
	expect(
		screen.queryByRole("region", { name: "Image task transcript" }),
	).not.toBeInTheDocument();
});

test("shows capability checking on fast switches between chat and image profiles", async () => {
	renderApp("#/", {
		profiles: [
			{ id: "default", name: "Conversation" },
			{ id: "image", name: "AI Task Image" },
		],
		capabilities: {
			image: {
				status: "ready",
				capabilities: { chat: false, generateImage: true, imageInput: false },
			},
		},
	});
	const status = within(
		screen.getByRole("region", { name: "Conversation" }),
	).getByRole("status");
	const profile = screen.getByLabelText("Profile");
	const idle = "Start a session or pick up an earlier conversation.";
	const checking = "Checking profile capabilities…";
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "New session" })).toBeEnabled(),
	);
	await screen.findByRole("option", { name: "AI Task Image" });
	await waitFor(() => expect(status).toHaveTextContent(idle));

	fireEvent.change(profile, { target: { value: "image" } });
	await screen.findByLabelText("Image prompt");
	expect(status).toHaveTextContent(checking);
	await waitFor(() => expect(status).toHaveTextContent(idle));

	fireEvent.change(profile, { target: { value: "default" } });
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "New session" })).toBeEnabled(),
	);
	expect(status).toHaveTextContent(checking);
});

test("keeps the composer when the profile list refreshes for the same profile", async () => {
	let resolveProfiles!: (response: Response) => void;
	const pendingProfiles = new Promise<Response>((resolve) => {
		resolveProfiles = resolve;
	});
	const { fetch } = renderApp("#/", {
		respond: (path) => (path === "api/profiles" ? pendingProfiles : undefined),
	});
	const composer = await screen.findByLabelText("Message");

	resolveProfiles(reply(profiles));
	await screen.findByRole("option", { name: "Test profile" });
	expect(
		fetch.mock.calls.filter(
			([path]) => path === "api/profiles/default/capabilities",
		),
	).toHaveLength(1);
	expect(screen.getByLabelText("Message")).toBe(composer);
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
