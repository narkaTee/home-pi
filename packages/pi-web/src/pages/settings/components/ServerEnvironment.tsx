import { createSignal, For, onSettled } from "solid-js";
import { api, jsonOptions, message } from "../../../api";
import styles from "./ServerEnvironment.module.css";

export default function ServerEnvironment() {
	const [names, setNames] = createSignal<string[]>();
	const [name, setName] = createSignal("");
	const [value, setValue] = createSignal("");
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal(false);
	const [busy, setBusy] = createSignal(true);
	let valueInput: HTMLInputElement | undefined;
	async function load() {
		const result = await api<{ names: string[] }>("api/environment");
		setNames(result.names);
	}
	async function run(operation: () => Promise<void>) {
		setBusy(true);
		setStatus("");
		setError(false);
		try {
			await operation();
		} catch (error) {
			setError(true);
			setStatus(message(error));
		} finally {
			setBusy(false);
		}
	}
	onSettled(() => {
		void run(load);
	});
	async function refreshAfterChange(success: string) {
		setStatus(success);
		try {
			await load();
		} catch (error) {
			setStatus(
				`${success} Could not refresh the variable list: ${message(error)}`,
			);
		}
	}
	function save(event: SubmitEvent) {
		event.preventDefault();
		const item = name();
		if (busy() || !item) return;
		void run(async () => {
			await api(
				`api/environment/${encodeURIComponent(item)}`,
				jsonOptions("PUT", { value: value() }),
			);
			setNames((current) => [...new Set([...(current ?? []), item])].sort());
			setName("");
			setValue("");
			await refreshAfterChange(
				"Saved. The process environment has been updated.",
			);
		});
	}
	function remove(item: string) {
		if (busy() || !window.confirm(`Delete ${item}?`)) return;
		void run(async () => {
			await api(`api/environment/${encodeURIComponent(item)}`, {
				method: "DELETE",
			});
			setNames((current) => current?.filter((name) => name !== item));
			await refreshAfterChange(
				"Deleted. The process environment has been updated.",
			);
		});
	}
	return (
		<section
			class="panel"
			id="server-environment"
			aria-labelledby="server-environment-title"
		>
			<header class="panel-heading">
				<div>
					<h3 id="server-environment-title">Environment</h3>
					<p class="muted">Variables shared by all profiles and extensions.</p>
				</div>
			</header>
			<div class={["panel-body", styles.body]}>
				<p class="muted">
					Changes apply immediately to the process environment. Extensions may
					cache values, and server settings read at startup still require a
					restart. Saved values override the inherited environment.
				</p>
				<div class={styles.tableFrame}>
					<table class={styles.table}>
						<caption class="visually-hidden">
							Saved environment variables
						</caption>
						<thead>
							<tr>
								<th scope="col">Variable</th>
								<th scope="col">Actions</th>
							</tr>
						</thead>
						<tbody>
							<For
								each={names()}
								fallback={
									<tr>
										<td colspan={2} class="muted">
											{names()
												? "No variables saved."
												: busy()
													? "Loading variables…"
													: "Variable list unavailable."}
										</td>
									</tr>
								}
							>
								{(item) => (
									<tr>
										<th scope="row">
											<code>{item}</code>
										</th>
										<td>
											<div class={["actions", styles.rowActions]}>
												<button
													type="button"
													class="secondary"
													disabled={busy()}
													aria-label={`Replace ${item}`}
													onClick={() => {
														setName(item);
														setValue("");
														valueInput?.focus();
													}}
												>
													Replace
												</button>
												<button
													type="button"
													class="danger"
													disabled={busy()}
													aria-label={`Delete ${item}`}
													onClick={() => remove(item)}
												>
													Delete
												</button>
											</div>
										</td>
									</tr>
								)}
							</For>
						</tbody>
					</table>
				</div>
			</div>
			<form onSubmit={save} aria-labelledby="environment-form-title">
				<div class={["panel-body", styles.editor]}>
					<h4 class={styles.formHeading} id="environment-form-title">
						Add or replace a variable
					</h4>
					<div class={styles.fields}>
						<div>
							<label for="environment-name">Variable name</label>
							<input
								id="environment-name"
								required
								pattern="[A-Za-z_][A-Za-z0-9_]*"
								spellcheck={false}
								autocomplete="off"
								disabled={busy()}
								value={name()}
								onInput={(event) => setName(event.currentTarget.value)}
							/>
						</div>
						<div>
							<label for="environment-value">Value</label>
							<input
								id="environment-value"
								ref={valueInput}
								type="password"
								required
								disabled={busy()}
								value={value()}
								onInput={(event) => setValue(event.currentTarget.value)}
								autocomplete="off"
							/>
						</div>
					</div>
				</div>
				<footer class="panel-actions actions">
					<p
						class={["status", { error: error() }]}
						role="status"
						aria-live="polite"
					>
						{status()}
					</p>
					<button type="submit" disabled={busy()}>
						Save variable
					</button>
				</footer>
			</form>
		</section>
	);
}
