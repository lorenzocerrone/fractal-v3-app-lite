// The requests to the API. A refused request throws its reason.

// A request that changes something holds the token of this start of the server. A
// page of another site cannot read it. A server that started again has a new token,
// so a refused token is asked for again, one time.

let token = null;

async function session(fresh = false) {
	if (token === null || fresh) {
		const response = await fetch('/api/session');
		token = response.ok ? (await response.json()).token : null;
	}
	return token;
}

async function send(method, path, body, fresh) {
	const options = { method, headers: {} };
	if (method !== 'GET') options.headers['x-fractal-token'] = (await session(fresh)) ?? '';
	if (body !== undefined) {
		options.headers['content-type'] = 'application/json';
		options.body = JSON.stringify(body);
	}
	return fetch(`/api${path}`, options);
}

async function request(method, path, body) {
	let response = await send(method, path, body, false);
	if (response.status === 401) response = await send(method, path, body, true);
	if (!response.ok) {
		let detail = response.statusText;
		try {
			const answer = await response.json();
			detail = typeof answer.detail === 'string' ? answer.detail : JSON.stringify(answer.detail);
		} catch {
			// The answer is not JSON: keep the status text.
		}
		const error = new Error(detail);
		error.status = response.status;
		throw error;
	}
	const type = response.headers.get('content-type') || '';
	return type.includes('json') ? response.json() : response.text();
}

export const api = {
	get: (path) => request('GET', path),
	post: (path, body = {}) => request('POST', path, body),
	put: (path, body) => request('PUT', path, body),
	patch: (path, body) => request('PATCH', path, body),
	delete: (path) => request('DELETE', path)
};

export function events(dataset, onMessage) {
	const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
	const url = `${scheme}://${location.host}/api/datasets/${encodeURIComponent(dataset)}/events`;
	let socket;
	let closed = false;
	let opened = false;
	async function open() {
		// A connection that never opened was refused, or the server was away: ask
		// for the token again.
		const now = await session(!opened).catch(() => null);
		if (closed) return;
		opened = false;
		socket = new WebSocket(`${url}?token=${encodeURIComponent(now ?? '')}`);
		socket.onopen = () => (opened = true);
		socket.onmessage = (event) => onMessage(JSON.parse(event.data));
		socket.onclose = () => {
			if (!closed) setTimeout(open, 1000);
		};
	}
	open();
	return () => {
		closed = true;
		socket?.close();
	};
}
