import { useAppContext } from "../app-context";
import Conversation from "../components/Conversation";

export default function Home() {
	const { profiles, conversation } = useAppContext();
	return <Conversation profiles={profiles()} state={conversation} />;
}
