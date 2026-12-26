import { Button, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import {
	defineFacet,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type {
	ModelId,
	ProviderId,
	TypedProviderRows,
} from "@earendil-works/pi-roam/v1/providers";
import {
	ErrorLine,
	FolderIcon,
	type MakeProps,
	SettingsIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useComponent,
	useMakeState,
	useMessages,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import {
	ModelPicker,
	useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { AssistWorkspace, Profile, type ProfileSettings } from "./contract.ts";
import { messages } from "./messages.ts";

const PROFILE_READ = ["profile"] as const;

export default defineFacet((_host, self) => {
	workspacePage(self, AssistWorkspace, {
		title: messages.message("assistWorkspace"),
		icon: FolderIcon,
	});
	thingPage(self, Profile, {
		title: messages.message("profile"),
		icon: SettingsIcon,
		configuration: true,
		face: { share: true },
		views: [],
		make: { component: ProfileMake },
		settings: { component: ProfileEditor, read: PROFILE_READ },
	});
	self.contribute(Translations, messages.translations);
});

// Supplying a make form gives Roam a step to ask for the name before creating the draft.
function ProfileMake({ onState }: MakeProps<Record<string, never>>) {
	useMakeState(onState, () => ({ kind: "ready", input: {} }), []);
	return null;
}

type ImageChoice = Extract<ProfileSettings, { kind: "image" }>["model"];
type Draft = {
	revision: number;
	kind: ProfileSettings["kind"];
	chatModel: ModelChoice | null;
	imageModel: ImageChoice | null;
	instructions: string;
};
type EditorProps = ThingSettingsProps<typeof Profile, typeof PROFILE_READ>;
type SaveProfile = NonNullable<EditorProps["held"]["can"]["edit"]>["save"];
type LoadImages = NonNullable<
	EditorProps["held"]["can"]["read"]
>["imageModels"];

function ProfileEditor({ workspace, held, readOnly }: EditorProps) {
	const { t } = useMessages(messages);
	const { profile } = held.data;
	if (!profile) return <Text>{t("noAccess")}</Text>;
	const save = readOnly ? undefined : held.can.edit?.save;
	const loadImages = held.can.read?.imageModels;
	if (!save || !loadImages) {
		const settings = profile.settings;
		return settings ? (
			<Stack gap="small">
				<Text>{t(settings.kind)}</Text>
				<Text>{settings.model.model}</Text>
				{settings.kind !== "image" && settings.instructions && (
					<Text>{settings.instructions}</Text>
				)}
			</Stack>
		) : (
			<Text>{t("draft")}</Text>
		);
	}
	return (
		<ProfileForm
			workspace={workspace}
			revision={profile.revision}
			settings={profile.settings}
			save={save}
			loadImages={loadImages}
		/>
	);
}

function ProfileForm({
	workspace,
	revision,
	settings,
	save,
	loadImages,
}: {
	readonly workspace: WorkspaceId;
	readonly revision: number;
	readonly settings: ProfileSettings | null;
	readonly save: SaveProfile;
	readonly loadImages: LoadImages;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [unsaved, setDraft] = useState<Draft>();
	const draft: Draft = unsaved ?? {
		revision,
		kind: settings?.kind ?? "conversation",
		chatModel: settings && settings.kind !== "image" ? settings.model : null,
		imageModel: settings?.kind === "image" ? settings.model : null,
		instructions:
			settings && settings.kind !== "image" ? settings.instructions : "",
	};
	const stale = draft.revision !== revision;
	const next =
		draft.kind === "image"
			? draft.imageModel && { kind: draft.kind, model: draft.imageModel }
			: draft.chatModel && {
					kind: draft.kind,
					model: draft.chatModel,
					instructions: draft.instructions,
				};
	const changed = JSON.stringify(next) !== JSON.stringify(settings);
	return (
		<Stack gap="small">
			<Text>{settings ? t("saved") : t("draft")}</Text>
			<label>
				{t("type")}{" "}
				<select
					aria-label={t("type")}
					disabled={settings !== null || action.pending}
					value={draft.kind}
					onChange={(event) => {
						const kind = event.currentTarget.value;
						if (kind === "conversation" || kind === "data" || kind === "image")
							setDraft({ ...draft, kind });
					}}
				>
					<option value="conversation">{t("conversation")}</option>
					<option value="data">{t("data")}</option>
					<option value="image">{t("image")}</option>
				</select>
			</label>
			{draft.kind === "image" ? (
				<ImagePicker
					value={draft.imageModel}
					onChange={(imageModel) => setDraft({ ...draft, imageModel })}
					load={loadImages}
				/>
			) : (
				<>
					<ChatPicker
						workspace={workspace}
						value={draft.chatModel}
						onChange={(chatModel) => setDraft({ ...draft, chatModel })}
					/>
					<TextArea
						aria-label={t("instructions")}
						placeholder={t("instructions")}
						rows={5}
						maxLength={8_000}
						value={draft.instructions}
						onChange={(event) =>
							setDraft({ ...draft, instructions: event.currentTarget.value })
						}
					/>
				</>
			)}
			{stale && (
				<>
					<Text>{t("profileChanged")}</Text>
					<Button onClick={() => setDraft(undefined)}>{t("reload")}</Button>
				</>
			)}
			<Button
				pending={action.pending}
				disabled={!next || !changed || stale}
				onClick={async () => {
					if (!next) return;
					const result = await action.run((ctx) =>
						save({ revision: draft.revision, settings: next }, ctx),
					);
					if (result.kind === "done")
						setDraft((current) => (current === draft ? undefined : current));
				}}
			>
				{t("save")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

function ChatPicker({
	workspace,
	value,
	onChange,
}: {
	readonly workspace: WorkspaceId;
	readonly value: ModelChoice | null;
	readonly onChange: (choice: ModelChoice) => void;
}) {
	const Picker = useComponent(ModelPicker);
	const models = useSessionModels(workspace, "new");
	const { t } = useMessages(messages);
	if (models.kind === "failed") return <ErrorLine text={models.error} />;
	if (models.kind === "unavailable") return <Text>{models.why}</Text>;
	const rows = models.kind === "ready" ? models.rows : undefined;
	const missing =
		value &&
		rows &&
		!rows.some(
			(row) =>
				row.provider === value.provider &&
				row.models.some((model) => model.model === value.model),
		);
	return Picker ? (
		<Stack gap="xSmall">
			<Picker
				models={rows}
				value={value}
				onChange={onChange}
				addProvidersAt={workspace}
				variant="rows"
			/>
			{missing && <Text>{t("modelUnavailable")}</Text>}
		</Stack>
	) : (
		<Text>{t("noAccess")}</Text>
	);
}

function ImagePicker({
	value,
	load,
	onChange,
}: {
	readonly value: ImageChoice | null;
	readonly load: LoadImages;
	readonly onChange: (value: ImageChoice) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [rows, setRows] = useState<TypedProviderRows[]>();
	const key = (provider: ProviderId, model: ModelId) =>
		JSON.stringify([provider, model]);
	const selected = value ? key(value.provider, value.model) : "";
	const missing =
		value &&
		!rows?.some(
			(row) =>
				row.provider === value.provider &&
				row.models.some((model) => model.model === value.model),
		);
	return (
		<Stack gap="xSmall">
			<Button
				pending={action.pending}
				onClick={async () => {
					const result = await action.run((ctx) => load({}, ctx));
					if (result.kind === "done") setRows(result.value);
				}}
			>
				{t("chooseImage")}
			</Button>
			<label>
				{t("imageModel")}{" "}
				<select
					aria-label={t("imageModel")}
					value={selected}
					disabled={!rows?.length}
					onChange={(event) => {
						const id = event.currentTarget.value;
						for (const row of rows ?? []) {
							const model = row.models.find(
								(model) => key(row.provider, model.model) === id,
							);
							if (model)
								onChange({ provider: row.provider, model: model.model });
						}
					}}
				>
					<option value="" disabled>
						{t("chooseImage")}
					</option>
					{missing && (
						<option value={selected} disabled>
							{value.model}
						</option>
					)}
					{rows?.map((row) => (
						<optgroup key={row.provider} label={row.name}>
							{row.models.map((model) => (
								<option
									key={model.model}
									value={key(row.provider, model.model)}
								>
									{model.name}
								</option>
							))}
						</optgroup>
					))}
				</select>
			</label>
			{rows?.length === 0 && <Text>{t("noImageModels")}</Text>}
			{rows && missing && <Text>{t("modelUnavailable")}</Text>}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
