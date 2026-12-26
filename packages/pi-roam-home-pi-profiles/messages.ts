import { profilesPlugin } from "./plugin.ts";

export const messages = profilesPlugin.messages({
	en: {
		profile: "Home Pi Profile",
		assistWorkspace: "Home Pi",
		connect: "Connect to this profile",
		read: "Read profile",
		edit: "Edit profile",
		save: "Save profile",
		saved: "Saved",
		reload: "Reload saved settings",
		instructions: "Instructions",
		type: "Profile type",
		imageModel: "Image model",
		chooseImage: "Choose an image model",
		conversation: "Conversation",
		data: "Generate data",
		image: "Generate image",
		draft: "Draft",
		noAccess: "This profile or workspace is not available.",
		noImageModels: "No image models are available in this workspace.",
		modelUnavailable:
			"The saved model is not available. Choose another model to replace it.",
		profileChanged:
			"This profile changed elsewhere. Reload the saved settings before editing.",
	},
});
