const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
	const response = await fetch(path, {
		...options,
		headers: { ...options.headers, "X-Home-Pi": "1" },
	});
	const text = await response.text();

	if (!response.ok) {
		try {
			throw new Error(JSON.parse(text).error || text);
		} catch (error) {
			if (error instanceof SyntaxError) throw new Error(text);
			throw error;
		}
	}
	return text;
}

function setStatus(id, text, error = false) {
	const element = $(id);
	element.textContent = text;
	element.classList.toggle("error", error);
}

$("prompt-form").addEventListener("submit", async (event) => {
	event.preventDefault();
	$("send").disabled = true;
	setStatus("prompt-status", "Waiting for Pi…");
	$("response-section").hidden = true;
	$("diagnostics").hidden = true;

	try {
		const result = JSON.parse(
			await api("api/prompt", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ prompt: $("prompt").value }),
			}),
		);
		const messages = Array.isArray(result.messages) ? result.messages : [];
		const assistant = messages
			.filter((message) => message.role === "assistant")
			.at(-1);
		const text = (assistant?.content || [])
			.filter((part) => part.type === "text")
			.map((part) => part.text)
			.join("\n");
		$("response").textContent =
			text ||
			assistant?.errorMessage ||
			result.error ||
			"No text response. See session diagnostics.";
		$("response-section").hidden = false;
		$("result").textContent = JSON.stringify(result, null, 2);
		$("diagnostics").hidden = false;
		setStatus("prompt-status", "");
	} catch (error) {
		setStatus("prompt-status", error.message, true);
		$("result").textContent = error.message;
		$("diagnostics").hidden = false;
		$("diagnostics").open = true;
	} finally {
		$("send").disabled = false;
	}
});

let loadedFile = null;

async function loadFile() {
	const name = $("file").value;
	loadedFile = null;
	$("save").disabled = true;
	setStatus("config-status", "Loading…");

	try {
		const content = await api(`api/files/${name}`);
		if ($("file").value !== name) return;

		$("json").value = content;
		loadedFile = name;
		$("save").disabled = false;
		setStatus("config-status", "Loaded");
	} catch (error) {
		setStatus("config-status", error.message, true);
	}
}

api("api/editor")
	.then(() => {
		$("editor").hidden = false;
		return loadFile();
	})
	.catch(() => {
		$("access-status").textContent =
			"Configuration is unavailable. Administrator access is required.";
	});

$("file").addEventListener("change", () => {
	loadedFile = null;
	$("save").disabled = true;
	$("json").value = "";
	setStatus("config-status", "Select Load to open this file.");
});

$("load").addEventListener("click", loadFile);

$("save").addEventListener("click", async () => {
	try {
		if (loadedFile !== $("file").value)
			throw new Error("Load the selected file before saving.");
		JSON.parse($("json").value);
		await api(`api/files/${$("file").value}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: $("json").value,
		});
		setStatus("config-status", "Saved");
	} catch (error) {
		setStatus("config-status", error.message, true);
	}
});
