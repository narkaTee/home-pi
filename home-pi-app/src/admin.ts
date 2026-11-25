export type AdminVerifier = (userId: string) => Promise<boolean>;

/** Supervisor's Core proxy authenticates the app as an administrator. */
export function createAdminVerifier(token: string | undefined): AdminVerifier {
	return async (userId) => {
		if (!token || !userId) return false;

		return new Promise<boolean>((resolve) => {
			let done = false;
			const ws = new WebSocket("ws://supervisor/core/websocket");

			const finish = (result: boolean) => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				ws.close();
				resolve(result);
			};

			const timer = setTimeout(() => finish(false), 5000);
			ws.onerror = () => finish(false);
			ws.onclose = () => finish(false);

			ws.onmessage = (event) => {
				try {
					const message = JSON.parse(String(event.data));

					if (message.type === "auth_required")
						ws.send(JSON.stringify({ type: "auth", access_token: token }));
					else if (message.type === "auth_ok")
						ws.send(JSON.stringify({ id: 1, type: "config/auth/list" }));
					else if (message.type === "result" && message.id === 1) {
						const users =
							message.success && Array.isArray(message.result)
								? message.result
								: [];
						finish(
							users.some(
								(user: {
									id?: unknown;
									is_active?: unknown;
									group_ids?: unknown;
								}) =>
									user.id === userId &&
									user.is_active === true &&
									Array.isArray(user.group_ids) &&
									user.group_ids.includes("system-admin"),
							),
						);
					} else if (message.type === "auth_invalid") finish(false);
				} catch {
					finish(false);
				}
			};
		});
	};
}
