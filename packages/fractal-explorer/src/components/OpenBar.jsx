// The URL of the data and the node to open in it. The base URL of the data service
// holds a token: it stays in the fragment of the page's URL, which the browser does
// not send to the server of the page.
import { useEffect, useState } from 'react';

export default function OpenBar({ source, node, onOpen, busy }) {
	const [url, setUrl] = useState(source);
	const [path, setPath] = useState(node);
	useEffect(() => setUrl(source), [source]);
	useEffect(() => setPath(node), [node]);

	const submit = (event) => {
		event.preventDefault();
		onOpen(url.trim(), path.trim());
	};

	return (
		<form className="card open" onSubmit={submit} aria-label="open a dataset">
			<label>
				<span>Data URL</span>
				<input
					type="url"
					required
					value={url}
					onChange={(event) => setUrl(event.target.value)}
					placeholder="http://127.0.0.1:<port>/<token>"
					spellCheck={false}
				/>
			</label>
			<label className="node">
				<span>Node (optional)</span>
				<input
					value={path}
					onChange={(event) => setPath(event.target.value)}
					placeholder="the dataset; or plate.zarr, plate.zarr/A/01/0"
					spellCheck={false}
				/>
			</label>
			<button type="submit" disabled={busy}>
				Open
			</button>
		</form>
	);
}
