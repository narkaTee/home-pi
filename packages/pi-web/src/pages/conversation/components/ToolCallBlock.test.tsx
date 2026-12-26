import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test, vi } from "vitest";
import ToolCallBlock from "./ToolCallBlock";

afterEach(cleanup);

function valueFor(label: string) {
	return screen.getByText(label, { selector: "figcaption" }).closest("figure");
}

test("shows tool input and output in separate labeled panels", () => {
	render(() => (
		<ToolCallBlock
			name="Search"
			input={{ query: "fruit" }}
			output={{ found: 3 }}
			open
		/>
	));
	expect(screen.getByText("Search").closest("details")).toHaveAttribute("open");
	expect(valueFor("Input")?.querySelector("pre")?.textContent).toBe(
		'{\n  "query": "fruit"\n}',
	);
	expect(valueFor("Output")?.querySelector("pre")?.textContent).toBe(
		'{\n  "found": 3\n}',
	);
});

test("distinguishes pending output from JSON null", () => {
	render(() => (
		<>
			<ToolCallBlock name="Search" status="running" />
			<ToolCallBlock name="Lookup" output={null} />
		</>
	));
	expect(screen.getByText("Waiting for output…")).toBeInTheDocument();
	expect(screen.getByText("null")).toBeInTheDocument();
});

test("shows an error alongside the tool output", () => {
	render(() => (
		<ToolCallBlock name="Lookup" output="No match" error="Tool call failed." />
	));
	expect(valueFor("Output")).toHaveTextContent("Tool call failed.");
	expect(valueFor("Output")?.querySelector("pre")).toHaveTextContent(
		"No match",
	);
});

test("shows the generated image below the collapsed call and opens the shared preview", () => {
	const openPreview = vi.fn((event: MouseEvent) => event.preventDefault());
	render(() => (
		<ToolCallBlock
			name="home_pi_generate_image"
			input={{ prompt: "An apple" }}
			output={{ imageId: "saved-id" }}
			result={{
				role: "toolResult",
				toolName: "home_pi_generate_image",
				details: { imageId: "saved-id" },
			}}
			imageUrl={(id) => `/images/${id}`}
			openPreview={openPreview}
		/>
	));
	const details = screen.getByText("home_pi_generate_image").closest("details");
	const link = screen.getByRole("link", { name: "Open generated image" });
	expect(details).not.toHaveAttribute("open");
	expect(details?.nextElementSibling).toBe(link);
	expect(link).toHaveAttribute("href", "/images/saved-id");
	expect(valueFor("Output")).toHaveTextContent('"imageId": "saved-id"');
	fireEvent.click(link);
	expect(openPreview).toHaveBeenCalledWith(expect.any(MouseEvent), {
		url: "/images/saved-id",
		alt: "Generated result",
	});
});
