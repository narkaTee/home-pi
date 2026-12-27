import { createSignal, Show } from "solid-js";
import { api } from "../../../api";

export const toolBridgeSettingsPath = "api/setting/bridge-token";

export default function ToolBridge() {
	const [busy, setBusy] = createSignal(false);
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal(false);
	const [manualToken, setManualToken] = createSignal<string>();

	async function copy() {
		if (busy()) return;
		setBusy(true);
		setStatus("");
		setError(false);
		setManualToken(undefined);
		try {
			const result = await api(toolBridgeSettingsPath, { method: "POST" });
			if (
				!result ||
				typeof result !== "object" ||
				!("token" in result) ||
				typeof result.token !== "string" ||
				!result.token
			)
				throw new Error("Invalid Tool Bridge token response.");
			const { token } = result;
			try {
				await navigator.clipboard.writeText(token);
				setStatus("Token copied.");
			} catch {
				// Browsers without clipboard access can still copy the token manually.
				setManualToken(token);
				setStatus("Automatic copying is unavailable. Copy the token below.");
			}
		} catch {
			// A failed request or invalid token response should not reach the clipboard.
			setError(true);
			setStatus("Could not retrieve the tool bridge token.");
		} finally {
			setBusy(false);
		}
	}

	async function rotate() {
		if (
			busy() ||
			!window.confirm(
				"Rotate the tool bridge token? Existing connections will stay open. New bridge connections require the new token. Copy it to consumers after rotating.",
			)
		)
			return;
		setBusy(true);
		setStatus("");
		setError(false);
		setManualToken(undefined);
		try {
			await api(toolBridgeSettingsPath, { method: "PUT" });
			setStatus("Token rotated. Copy the new token to consumers.");
		} catch {
			// Do not report success if the request or response decoding failed.
			setError(true);
			setStatus("Could not rotate the tool bridge token.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<section
			id="server-tool-bridge"
			class="panel"
			aria-labelledby="server-tool-bridge-title"
		>
			<header class="panel-heading">
				<div>
					<h3 id="server-tool-bridge-title">Tool Bridge</h3>
					<p class="muted">
						This token lets trusted clients supply tools and system prompts for
						a turn. Copy it to consumers that need bridge access.
					</p>
				</div>
			</header>
			<footer class="panel-actions actions">
				<p class={["status", { error: error() }]} role="status">
					{status()}
				</p>
				<button type="button" disabled={busy()} onClick={() => void copy()}>
					Copy token
				</button>
				<button
					type="button"
					class="danger"
					disabled={busy()}
					onClick={() => void rotate()}
				>
					Rotate token
				</button>
			</footer>
			<Show when={manualToken()}>
				{(token) => (
					<div class="panel-body">
						<label for="tool-bridge-token">Tool bridge token</label>
						<input
							id="tool-bridge-token"
							value={token()}
							readonly
							spellcheck={false}
							autocomplete="off"
							onFocus={(event) => event.currentTarget.select()}
						/>
						<button
							type="button"
							class="secondary"
							onClick={() => {
								setManualToken(undefined);
								setStatus("");
							}}
						>
							Hide token
						</button>
					</div>
				)}
			</Show>
		</section>
	);
}
