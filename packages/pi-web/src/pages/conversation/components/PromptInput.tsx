export default function PromptInput(props: {
	id: string;
	label: string;
	placeholder: string;
	value: string;
	onInput: (value: string) => void;
}) {
	return (
		<>
			<label for={props.id}>{props.label}</label>
			<textarea
				id={props.id}
				rows={4}
				placeholder={props.placeholder}
				required
				value={props.value}
				onInput={(event) => props.onInput(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (
						event.key !== "Enter" ||
						event.shiftKey ||
						event.ctrlKey ||
						event.altKey ||
						event.metaKey ||
						event.isComposing
					)
						return;
					event.preventDefault();
					if (event.repeat) return;
					event.currentTarget.form
						?.querySelector<HTMLButtonElement>('button[type="submit"]:enabled')
						?.click();
				}}
			/>
		</>
	);
}
