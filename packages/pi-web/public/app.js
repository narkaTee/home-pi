import { $, api } from "./api.js";
import {
	discardChanges,
	initializeSettings,
	isBusy,
	isDirty,
} from "./settings.js";

function showPage(settings) {
	if (!settings && (isBusy() || !discardChanges())) return;
	$("settings-page").hidden = !settings;
	$("conversation-page").hidden = settings;
	for (const [id, active] of [
		["show-settings", settings],
		["show-conversation", !settings],
	]) {
		$(id).classList.toggle("secondary", !active);
		if (active) $(id).setAttribute("aria-current", "page");
		else $(id).removeAttribute("aria-current");
	}
}
$("show-settings").addEventListener("click", () => showPage(true));
$("show-conversation").addEventListener("click", () => showPage(false));
window.addEventListener("beforeunload", (event) => {
	if (isDirty() || isBusy()) {
		event.preventDefault();
		event.returnValue = "";
	}
});

api("api/editor")
	.then(async () => {
		await initializeSettings();
		$("show-settings").hidden = false;
	})
	.catch((error) => {
		$("access-status").textContent =
			`Configuration is unavailable: ${error.message}`;
	});
