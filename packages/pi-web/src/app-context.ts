import {
	type Accessor,
	createContext,
	type Setter,
	useContext,
} from "solid-js";
import type { Profile } from "./api";
import type { createConversationState } from "./pages/conversation/conversation-state";

export interface AppContextValue {
	conversation: ReturnType<typeof createConversationState>;
	profiles: Accessor<Profile[]>;
	setProfiles: Setter<Profile[]>;
	access: Accessor<"loading" | "allowed" | "denied">;
	accessStatus: Accessor<string>;
	refreshProfiles: () => Promise<Profile[]>;
}
export const AppContext = createContext<AppContextValue>();
export function useAppContext() {
	const context = useContext(AppContext);
	if (!context) throw new Error("App context unavailable");
	return context;
}
