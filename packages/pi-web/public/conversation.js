import { $, api, jsonOptions, setStatus } from "./api.js";

export function setPromptProfiles(profiles) {
	const select = $("prompt-profile");
	const selected = select.value;
	select.replaceChildren();
	for (const profile of profiles) {
		const option = document.createElement("option");
		option.value = profile.id;
		option.textContent = profile.name;
		select.append(option);
	}
	select.value = profiles.some((profile) => profile.id === selected)
		? selected
		: "default";
}

$("prompt-form").addEventListener("submit", async (event) => {
	event.preventDefault();
	$("send").disabled = true;
	setStatus("prompt-status", "Waiting for Pi…");
	$("response-section").hidden = true;
	$("diagnostics").hidden = true;
	try {
		const result = JSON.parse(
			await api(
				"api/prompt",
				jsonOptions("POST", {
					prompt: $("prompt").value,
					profileId: $("prompt-profile").value,
				}),
			),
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
