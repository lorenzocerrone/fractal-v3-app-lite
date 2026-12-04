// The requests to the API. A refused request throws its reason.

async function request(method, path, body) {
	const options = { method, headers: {} };
	if (body !== undefined) {
		options.headers['content-type'] = 'application/json';
		options.body = JSON.stringify(body);
	}
	const response = await fetch(`/api${path}`, options);
	if (!response.ok) {
		let detail = response.statusText;
		try {
			const answer = await response.json();
			detail = typeof answer.detail === 'string' ? answer.detail : JSON.stringify(answer.detail);
		} catch {
			// The answer is not JSON: keep the status text.
		}
		throw new Error(detail);
	}
	const type = response.headers.get('content-type') || '';
	return type.includes('json') ? response.json() : response.text();
}

export const api = {
	get: (path) => request('GET', path),
	post: (path, body = {}) => request('POST', path, body),
	put: (path, body) => request('PUT', path, body),
	delete: (path) => request('DELETE', path)
};

export function events(dataset, onMessage) {
	const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
	const url = `${scheme}://${location.host}/api/datasets/${encodeURIComponent(dataset)}/events`;
	let socket;
	let closed = false;
	function open() {
		socket = new WebSocket(url);
		socket.onmessage = (event) => onMessage(JSON.parse(event.data));
		socket.onclose = () => {
			if (!closed) setTimeout(open, 1000);
		};
	}
	open();
	return () => {
		closed = true;
		socket.close();
	};
}
