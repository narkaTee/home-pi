import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { AssistBridge } from "./assist-socket.ts";

const MAX_CALLS = 8;
const unavailable = { kind: "unavailable" } as const;

type Call = {
	id: string;
	name: string;
	args: Parameters<AssistBridge["call"]>[1];
};
type Result =
	| typeof unavailable
	| { kind: "result"; data: object; error: boolean };

/** A lease exists only while the original HA request can receive tools. */
export function sessionAssist() {
	const active = new Map<SessionId, Lease>();
	return {
		open(
			session: SessionId,
			request: string,
			bridge: AssistBridge,
			signal: AbortSignal,
		) {
			if (active.has(session) || signal.aborted) return;
			const lease = new Lease(request, bridge, signal);
			active.set(session, lease);
			return {
				close() {
					if (active.get(session) !== lease) return;
					active.delete(session);
					lease.close();
				},
				get failed() {
					return lease.failed;
				},
			};
		},
		async call(
			session: SessionId,
			request: string,
			input: Call,
			signal: AbortSignal,
		): Promise<Result> {
			const lease = active.get(session);
			return lease?.request === request
				? lease.call(input, signal)
				: unavailable;
		},
	};
}

class Lease {
	readonly request: string;
	readonly #bridge: AssistBridge;
	readonly #stop = new AbortController();
	readonly #request: AbortSignal;
	readonly #offered: Set<string>;
	readonly #seen = new Set<string>();
	#busy = false;
	failed = false;

	constructor(request: string, bridge: AssistBridge, signal: AbortSignal) {
		this.request = request;
		this.#bridge = bridge;
		this.#request = signal;
		this.#offered = new Set(bridge.tools.map(({ name }) => name));
	}

	close() {
		this.#stop.abort();
	}

	async call({ id, name, args }: Call, worker: AbortSignal): Promise<Result> {
		const signal = AbortSignal.any([this.#request, this.#stop.signal, worker]);
		if (signal.aborted || !this.#offered.has(name)) return unavailable;
		if (this.#busy || this.#seen.has(id) || this.#seen.size >= MAX_CALLS) {
			this.#fail();
			return unavailable;
		}
		// Reserve before awaiting access checks or making the HA dispatch. A lost reply is not retried.
		this.#seen.add(id);
		this.#busy = true;
		try {
			const { data, error } = await this.#bridge.call(name, args, signal);
			if (
				signal.aborted ||
				(error &&
					"error" in data &&
					typeof data.error === "string" &&
					data.error.startsWith("Action outcome is unknown"))
			) {
				this.#fail();
				return unavailable;
			}
			return { kind: "result", data, error };
		} catch {
			this.#fail();
			return unavailable;
		} finally {
			this.#busy = false;
		}
	}

	#fail() {
		this.failed = true;
		this.close();
	}
}
