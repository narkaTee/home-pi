export const $ = (id) => document.getElementById(id);

export async function api(path, options = {}) {
	const response = await fetch(path, {
		...options,
		headers: { ...options.headers, "X-Home-Pi": "1" },
	});
	const text = await response.text();
	if (!response.ok) {
		let message = text;
		try {
			message = JSON.parse(text).error || text;
		} catch {
			/* Non-JSON error response. */
		}
		throw new Error(message || `Request failed (${response.status})`);
	}
	return text;
}

export function setStatus(id, text, error = false) {
	const element = $(id);
	element.textContent = text;
	element.classList.toggle("error", error);
}

export function jsonOptions(method, value) {
	return {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(value),
	};
}
