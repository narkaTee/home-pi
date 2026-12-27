import {
	isSessionCommand,
	isSessionServerFrame,
	type SessionCommand,
	type SessionEventFrame,
	type SessionImage,
} from "@home-pi/protocol/session";

export interface SessionTarget {
	profileId: string;
	sessionId: string;
}
export interface SessionSummary extends SessionTarget {
	name?: string;
	busy: boolean;
}
export interface Message {
	role: string;
	content?: string | Block[];
	toolCallId?: string;
	toolName?: string;
	details?: { imageId?: string };
	isError?: boolean;
	errorMessage?: string;
}
export const imageMimeTypes = [
	"image/jpeg",
	"image/png",
	"image/gif",
	"image/webp",
];

export type TurnImage = SessionImage;

export function isImageMimeType(value: string): value is TurnImage["mimeType"] {
	return imageMimeTypes.includes(value);
}

export interface Block {
	type: string;
	id?: string;
	text?: string;
	thinking?: string;
	name?: string;
	arguments?: unknown;
	mimeType?: string;
	data?: string;
}
export interface PiEvent {
	type: string;
	message?: Message;
	toolCallId?: string;
	toolName?: string;
	args?: unknown;
	partialResult?: unknown;
	result?: unknown;
	isError?: boolean;
}
export type SessionEvent = SessionEventFrame;

type BrowserCommand<T = Exclude<SessionCommand, { op: "tool_result" }>> =
	T extends SessionCommand ? Omit<T, "id" | "systemPrompt" | "assist"> : never;

export function sessionUrl(page: string) {
	const url = new URL("api/sessions/ws", page);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	return url;
}

export function connectSessions(handlers: {
	open: () => void;
	close: () => void;
	event: (event: SessionEvent) => void;
}) {
	const socket = new WebSocket(sessionUrl(window.location.href));
	let nextId = 0;
	const pending = new Map<
		string,
		{ resolve: (value: unknown) => void; reject: (error: Error) => void }
	>();
	socket.addEventListener("open", handlers.open);
	socket.addEventListener("error", () => socket.close());
	socket.addEventListener("close", () => {
		for (const request of pending.values())
			request.reject(new Error("Connection lost. The command may have run."));
		pending.clear();
		handlers.close();
	});
	socket.addEventListener("message", (message) => {
		if (typeof message.data !== "string") return;
		let frame: unknown;
		try {
			frame = JSON.parse(message.data);
		} catch {
			return;
		}
		if (!isSessionServerFrame(frame)) return;
		if (frame.kind === "event") handlers.event(frame);
		else if (frame.kind === "response" && frame.id !== null) {
			const request = pending.get(frame.id);
			if (!request) return;
			pending.delete(frame.id);
			if (frame.ok) request.resolve(frame.result);
			else request.reject(new Error(frame.error || "Session command failed"));
		}
	});
	return {
		close: () => socket.close(),
		async request<T = void>(command: BrowserCommand) {
			if (socket.readyState !== WebSocket.OPEN)
				throw new Error("Not connected to Pi");
			const id = String(++nextId);
			const frame = { id, ...command };
			if (!isSessionCommand(frame)) throw new Error("Invalid session command");
			return new Promise<T>((resolve, reject) => {
				pending.set(id, { resolve: (value) => resolve(value as T), reject });
				try {
					socket.send(JSON.stringify(frame));
				} catch (error) {
					pending.delete(id);
					reject(error);
				}
			});
		},
	};
}
