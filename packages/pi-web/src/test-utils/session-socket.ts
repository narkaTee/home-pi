import { vi } from "vitest";
import type { Message, TurnImage } from "../session-client";

interface Command {
	id: string;
	op: string;
	profileId: string;
	sessionId?: string;
	text?: string;
	images?: TurnImage[];
}
export function mockSessionSocket() {
	const sockets: MockSocket[] = [];
	class MockSocket extends EventTarget {
		static OPEN = 1;
		readyState = 0;
		commands: Command[] = [];
		history = new Map<string, Message[]>();
		imageSessions = new Set<string>();
		turnError?: string;
		imageError?: string;
		private pauses = new Map<string, Promise<void>>();
		pause(op: string) {
			let resume!: () => void;
			this.pauses.set(
				op,
				new Promise<void>((resolve) => {
					resume = resolve;
				}),
			);
			return () => {
				this.pauses.delete(op);
				resume();
			};
		}
		constructor() {
			super();
			sockets.push(this);
			queueMicrotask(() => {
				if (this.readyState === 0) {
					this.readyState = 1;
					this.dispatchEvent(new Event("open"));
				}
			});
		}
		frame(payload: object) {
			this.dispatchEvent(
				new MessageEvent("message", { data: JSON.stringify(payload) }),
			);
		}
		event(
			type: string,
			profileId: string,
			sessionId: string,
			event?: unknown,
			busy?: boolean,
		) {
			this.frame({ kind: "event", type, profileId, sessionId, event, busy });
		}
		send(text: string) {
			const command = JSON.parse(text) as Command;
			const { id, op, profileId, sessionId } = command;
			this.commands.push(command);
			queueMicrotask(async () => {
				const pause = this.pauses.get(op);
				if (pause) await pause;
				if (this.readyState !== 1) return;
				let result: unknown;
				if (op === "watch") result = { profileId, sessions: [] };
				const error =
					op === "turn"
						? this.turnError
						: op === "generate_image"
							? this.imageError
							: undefined;
				if (error) {
					this.frame({
						kind: "response",
						id,
						ok: false,
						error,
					});
					return;
				}
				if (op === "attach")
					result = {
						profileId,
						sessionId,
						busy: false,
						imageInput: true,
						kind: this.imageSessions.has(sessionId ?? "")
							? "image-generation"
							: undefined,
						messages: this.history.get(sessionId ?? "") ?? [
							{ role: "user", content: "Saved history" },
						],
					};
				if (op === "generate_image") {
					const image = {
						type: "image",
						mimeType: "image/png",
						data: "YXBwbGU=",
					};
					this.imageSessions.add("generated-id");
					this.history.set("generated-id", [
						{ role: "user", content: command.text },
						{ role: "Image result", content: [image] },
					]);
					result = { sessionId: "generated-id", image, model: "test-image" };
					this.event("session_created", profileId, "generated-id");
				}
				if (op === "create") {
					this.history.set("new-id", []);
					result = { profileId, sessionId: "new-id" };
					this.event("session_created", profileId, "new-id");
				}
				this.frame({ kind: "response", id, ok: true, result });
			});
		}
		close() {
			if (this.readyState === 3) return;
			this.readyState = 3;
			this.dispatchEvent(new Event("close"));
		}
	}

	vi.stubGlobal("WebSocket", MockSocket);
	return sockets;
}
